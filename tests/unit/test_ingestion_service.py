from types import SimpleNamespace

import pytest

from app.config import settings
from app.services import ingestion_service as svc
from app.services import repo_sources

WINDOW = {"method": "sliding_window", "chunk_size": 20, "chunk_overlap": 5}
CHUNKING = {"web": WINDOW, "markdown": WINDOW, "pdf": WINDOW}


def resource(**kw):
    base = dict(
        id=5, course_id=2, resource_type="SYLLABUS", origin="URL",
        url="https://example.edu/syllabus#top", original_location=None,
        upload_path=None,
    )  # fmt: skip
    return SimpleNamespace(**{**base, **kw})


def profile():
    return SimpleNamespace(
        id=1, name="p", embedding_model="m", chunking=CHUNKING, collection_name="c2-p"
    )


HTML = b"""<html><body><h1>Syllabus</h1><p>Intro text.</p>
<h2>Late Policy</h2><p>You get three slip days for the whole semester, no more.</p>
</body></html>"""


def test_web_url_source_has_no_fragment_and_plain_anchors():
    source = svc._web_source(resource(), HTML)
    assert source.files[0].source_url == "https://example.edu/syllabus"
    assert source.files[0].resource_type == "syllabus"


def test_web_upload_source_uses_original_location():
    res = resource(origin="UPLOAD", original_location="https://x.edu/s.html")
    assert svc._web_source(res, HTML).files[0].source_url == "https://x.edu/s.html"


async def test_build_chunks_metadata_for_web_url():
    res = resource()
    chunks = await svc.build_chunks(svc._web_source(res, HTML), profile(), res)
    assert [c.id for c in chunks] == ["r5::-1:0", "r5::-1:1"]
    late = chunks[1]
    assert late.metadata["heading_path"] == "Syllabus > Late Policy"
    assert late.metadata["fragment_start"] == "You get three slip days"
    assert late.metadata["course_id"] == 2 and late.metadata["resource_id"] == 5
    assert late.metadata["line_start"] == -1 and late.metadata["page"] == -1
    assert late.text.startswith("Late Policy\n")


async def test_upload_web_chunks_have_fragment():
    res = resource(origin="UPLOAD", original_location="https://x.edu/s.html")
    chunks = await svc.build_chunks(svc._web_source(res, HTML), profile(), res)
    assert chunks[1].metadata["fragment_start"] == "You get three slip days"


async def test_chunk_ids_are_deterministic_and_unique():
    res = resource()
    first = await svc.build_chunks(svc._web_source(res, HTML), profile(), res)
    second = await svc.build_chunks(svc._web_source(res, HTML), profile(), res)
    assert [c.id for c in first] == [c.id for c in second]
    assert len({c.id for c in first}) == len(first)


def test_repo_clone_source_urls(tmp_path):
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "my file.md").write_text("# Title\n\nSome body text here.\n")
    res = resource(resource_type="REPOSITORY", url="https://gitlab.example.com/g/r.git/")
    source = svc._repo_source(tmp_path, res, "abc123")
    file = source.files[0]
    assert file.file_path == "docs/my file.md"
    assert file.source_url == (
        "https://gitlab.example.com/g/r/-/blob/abc123/docs/my%20file.md"
    )
    assert file.resource_type == "repo_markdown" and source.commit_sha == "abc123"


def test_repo_zip_source_url_uses_original_location(tmp_path):
    (tmp_path / "a.md").write_text("# T\n\nbody words\n")
    res = resource(
        resource_type="REPOSITORY",
        origin="UPLOAD",
        original_location="https://h/x/-/blob/main/",
    )
    source = svc._repo_source(tmp_path, res, None)
    assert source.files[0].source_url == "https://h/x/-/blob/main/a.md"
    assert source.commit_sha is None


async def test_markdown_line_numbers_reach_metadata(tmp_path):
    (tmp_path / "a.md").write_text("# T\n\nline one\nline two\n")
    res = resource(resource_type="REPOSITORY", origin="UPLOAD", original_location="u")
    chunks = await svc.build_chunks(
        svc._repo_source(tmp_path, res, None), profile(), res
    )
    assert chunks[0].metadata["line_start"] == 1
    assert chunks[0].metadata["line_end"] == 4
    assert chunks[0].metadata["file_path"] == "a.md"
    assert chunks[0].id == "r5:a.md:-1:0"


async def test_too_many_chunks_fails(monkeypatch):
    monkeypatch.setattr(svc, "MAX_CHUNKS", 1)
    res = resource()
    with pytest.raises(svc.IngestionError, match="Too many chunks"):
        await svc.build_chunks(svc._web_source(res, HTML), profile(), res)


def test_safe_error_scrubs_token_and_truncates(monkeypatch):
    monkeypatch.setattr(settings, "GITLAB_TOKEN", "s3cret")
    message = svc.safe_error(
        repo_sources.IngestionSourceError("clone of https://oauth2:s3cret@h failed")
    )
    assert "s3cret" not in message and "***" in message
    assert len(svc.safe_error(RuntimeError("x" * 2000))) == svc.MAX_ERROR_CHARS


def test_save_and_remove_upload(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))
    path = svc.save_upload(9, "zip", b"data")
    assert path.endswith("9/source.zip")
    svc.remove_upload(9)
    assert not (tmp_path / "9").exists()


def test_non_utf8_markdown_is_skipped_with_a_note(tmp_path):
    (tmp_path / "bad.md").write_bytes(b"# T\n\n\xff\xfe not utf-8\n")
    (tmp_path / "good.md").write_text("# T\n\nbody words\n")
    res = resource(resource_type="REPOSITORY", origin="UPLOAD", original_location="u")
    source = svc._repo_source(tmp_path, res, None)
    assert [f.file_path for f in source.files] == ["good.md"]
    assert any("bad.md" in n and "UTF-8" in n for n in source.notes)


async def test_incremental_sync_recovers_and_scopes_metadata(monkeypatch):
    from unittest.mock import AsyncMock

    clients = svc.rag_clients
    old = {}
    reads = AsyncMock(return_value=old)
    embed = AsyncMock(return_value=[[1.0]])
    write = AsyncMock()
    update = AsyncMock()
    delete = AsyncMock()
    for name, fn in [("resource_metadata", reads), ("embed", embed), ("upsert_chunks", write),
                     ("refresh_metadata", update), ("delete_ids", delete)]:
        monkeypatch.setattr(clients, name, fn)
    p = profile()
    p.chunking = {**CHUNKING, "web": {"method": "semantic", "max_size": 20}}
    source = svc._web_source(resource(), HTML)
    source.files[0].units = source.files[0].units[:1]
    built = AsyncMock(return_value=[svc.BuiltChunk("a", "answer", "question", {"resource_id": 5})])
    monkeypatch.setattr(svc, "build_chunks", built)
    assert await svc._sync_profile(resource(), p, source) == 1
    reads.assert_awaited_once_with("c2-p", 5)
    old["a"] = write.await_args.args[4][0].copy()
    assert await svc._sync_profile(resource(), p, source) == 1
    assert built.await_count == embed.await_count == write.await_count == 1

    old["extra"] = {}
    await svc._sync_profile(resource(), p, source)
    assert built.await_count == 2
    delete.assert_awaited_once_with("c2-p", ["extra"])
    assert embed.await_count == 1
    built.return_value[0].metadata["line_start"] = 9
    source.commit_sha = "revision"
    await svc._sync_profile(resource(), p, source)
    assert update.await_args.args[1]["a"]["line_start"] == 9
    assert embed.await_count == 1
    p.embedding_model = "another"
    embed.side_effect = TimeoutError
    with pytest.raises(TimeoutError):
        await svc._sync_profile(resource(), p, source)
    assert delete.await_count == 2 and write.await_count == 1
    embed.side_effect = None
    await svc._sync_profile(resource(), p, source)
    assert write.await_count == 2


async def test_changed_answers_and_legacy_rows_refresh(monkeypatch):
    from unittest.mock import AsyncMock

    embed = AsyncMock(return_value=[[1.0]])
    write = AsyncMock()
    monkeypatch.setattr(svc.rag_clients, "embed", embed)
    monkeypatch.setattr(svc.rag_clients, "upsert_chunks", write)
    chunk = svc.BuiltChunk("qa:1", "old answer", "question", {})
    await svc._write_chunks(profile(), [chunk], {"qa:1": {}})
    old = {chunk.id: chunk.metadata.copy()}
    await svc._write_chunks(profile(), [chunk], old)
    assert write.await_count == 1
    chunk.text = "new answer"
    await svc._write_chunks(profile(), [chunk], old)
    assert write.await_args.args[3] == ["new answer"]
    assert write.await_count == 2
