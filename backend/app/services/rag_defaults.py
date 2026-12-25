"""Default RAG settings shared by course settings and the compare baseline."""

# Calibrated on 2026-10-22 (design doc 4.10): fewest errors on our own question set.
DEFAULT_SIMILARITY_THRESHOLD = 0.36

# The only OpenAI models that staff can choose, the default first (design doc 4.3.2).
# A generation model must accept reasoning_effort "none".
EMBEDDING_MODELS = ("text-embedding-3-small", "text-embedding-3-large")
GENERATION_MODELS = ("gpt-6-luna", "gpt-6.1-terra")
DEFAULT_GENERATION_MODEL = GENERATION_MODELS[0]

# The baseline system prompt (design doc 4.5.3).
BASELINE_GUARDRAIL = (
    "Only use the information provided in the tagged context to answer questions. "
    "If the context does not contain enough information to answer, say so rather "
    "than guessing."
)

AI_USERNAME = "qna-assistant"
AI_DISPLAY_NAME = "QnA Assistant"
