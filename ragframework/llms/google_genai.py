from langchain_core.language_models.chat_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI

from ragframework.llms.base import BaseLLMProvider

DEFAULT_MAX_RETRIES = 3


class _GeminiChatModel(ChatGoogleGenerativeAI):
    """``ChatGoogleGenerativeAI`` plus the cheap check used by ``/v1/ready``."""

    def probe(self) -> bool:
        # models.get is a metadata call: it validates the API key and the
        # model name without generating (or billing) any tokens.
        from google import genai

        assert self.google_api_key is not None
        client = genai.Client(api_key=self.google_api_key.get_secret_value())
        client.models.get(model=self.model)
        return True


class GoogleGenAIProvider(BaseLLMProvider):
    """Google Gemini LLM connector.

    Reads the model name and API key *only* from the adopter-supplied
    ``config`` dict.  No fallback to ``os.getenv`` – the adopter's
    configuration is the single source of truth.

    Transient errors (rate limits, 5xx, connection failures) are retried by
    the Google SDK; ``max_retries`` (``LLM_CONFIG__MAX_RETRIES``) is the total
    number of attempts, ``1`` meaning no retry.
    """

    @classmethod
    def from_config(cls, config: dict) -> BaseChatModel:
        api_key = config.get("api_key")
        model = config.get("model", "gemini-3.5-flash-lite")
        timeout = config.get("timeout")
        if not api_key:
            raise ValueError(
                "Gemini API key is required. "
                "Set LLM_CONFIG__API_KEY in your .env or provide api_key in llm_config."
            )
        max_retries = int(config.get("max_retries", DEFAULT_MAX_RETRIES))
        kwargs = {"model": model, "google_api_key": api_key, "max_retries": max_retries}
        if timeout is not None:
            kwargs["timeout"] = timeout
        return _GeminiChatModel(**kwargs)
