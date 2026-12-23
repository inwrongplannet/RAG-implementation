import logging
from collections.abc import Callable, Iterator
from typing import Any

from langchain_core.chat_history import BaseChatMessageHistory
from langchain_core.documents import Document
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder

logger = logging.getLogger(__name__)

DEFAULT_SYSTEM_PROMPT = (
    "You are a helpful assistant answering based ONLY on the provided context.\n\n"
    "Context:\n{context}"
)


class ConversationalRagChain:
    """Retrieve, stuff the context into the prompt with the session's chat
    history, and generate; then persist the turn to the session history.

    Replaces ``RunnableWithMessageHistory`` (deprecated) with explicit
    history passing: the history store stays whatever ``get_session_history``
    returns (our ``memory/`` backends). The session is chosen with
    ``config={"configurable": {"session_id": ...}}`` exactly as before, and
    ``stream`` yields ``{"context": [...], "history_turns": n}``, where n is the
    number of earlier turns in the prompt, then ``{"answer": <token>}`` chunks.
    """

    def __init__(
        self,
        llm: BaseChatModel,
        retriever,
        get_session_history: Callable[[str], BaseChatMessageHistory],
        system_prompt: str,
    ):
        prompt = ChatPromptTemplate.from_messages([
            ("system", system_prompt),
            MessagesPlaceholder(variable_name="chat_history"),
            ("human", "{input}"),
        ])
        self._model_chain = prompt | llm
        self._retriever = retriever
        self._get_session_history = get_session_history

    @staticmethod
    def _session_id(config: dict | None) -> str:
        try:
            return config["configurable"]["session_id"]  # type: ignore[index]
        except (KeyError, TypeError):
            raise ValueError(
                "config={'configurable': {'session_id': ...}} is required"
            ) from None

    @staticmethod
    def _format_docs(docs: list[Document]) -> str:
        return "\n\n".join(d.page_content for d in docs)

    @staticmethod
    def _text(message: BaseMessage) -> str:
        return ChatGeneration(message=message).text

    def _prepare(self, query: str, config: dict | None):
        history = self._get_session_history(self._session_id(config))
        docs = self._retriever.invoke(query)
        payload = {
            "input": query,
            "chat_history": list(history.messages),
            "context": self._format_docs(docs),
        }
        return history, docs, payload

    @staticmethod
    def _save_turn(history: BaseChatMessageHistory, query: str, answer: str) -> None:
        history.add_messages([HumanMessage(content=query), AIMessage(content=answer)])

    def stream(self, input: dict[str, Any], config: dict | None = None) -> Iterator[dict]:
        query = input["input"]
        history, docs, payload = self._prepare(query, config)
        # Counted from the prompt itself: the stored history can change meanwhile.
        yield {"context": docs, "history_turns": len(payload["chat_history"]) // 2}
        parts: list[str] = []
        # Take the text here instead of piping into StrOutputParser: closing a piped
        # stream early makes LangChain read the model's answer to its end, so an
        # abandoned question would keep generating and hold up other requests.
        for chunk in self._model_chain.stream(payload):
            token = self._text(chunk)
            if token:
                parts.append(token)
                yield {"answer": token}
        # Only a fully generated turn is stored (a failed/abandoned stream
        # leaves the history untouched).
        self._save_turn(history, query, "".join(parts))

    def invoke(self, input: dict[str, Any], config: dict | None = None) -> dict:
        query = input["input"]
        history, docs, payload = self._prepare(query, config)
        answer = self._text(self._model_chain.invoke(payload))
        self._save_turn(history, query, answer)
        return {"input": query, "context": docs, "answer": answer}


def build_rag_chain(
    llm: BaseChatModel,
    retriever,
    *,
    get_session_history=None,
    system_prompt: str | None = None,
) -> ConversationalRagChain:
    if system_prompt is None:
        system_prompt = DEFAULT_SYSTEM_PROMPT

    if get_session_history is None:
        raise ValueError("A get_session_history function must be provided.")

    chain = ConversationalRagChain(llm, retriever, get_session_history, system_prompt)

    logger.info(
        "Built RAG chain",
        extra={"model": getattr(llm, "model", "unknown")},
    )

    return chain
