import ssl

from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from .config import settings



def mysql_connect_args() -> dict:
    """Encrypt the MySQL connection. MySQL 8 needs this for a password login.

    MySQL generates its own self-signed certificate, so there is no authority to check it
    against. Verify the certificate here if the database ever leaves the private network.
    """
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    return {"ssl": context}


engine = create_async_engine(
    settings.DATABASE_URL,
    connect_args=mysql_connect_args(),
    echo=settings.is_development,
    pool_pre_ping=True,
    pool_recycle=3600,
)

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncSession:
    # FastAPI runs the code after `yield` when the response is already sent. A write
    # endpoint must therefore commit itself, or the client's next request can miss it.
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
