import gc

from langchain_core.chat_history import InMemoryChatMessageHistory
from langchain_core.documents import Document
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda

from ragframework.core.generation import build_rag_chain

CONFIG = {"configurable": {"session_id": "s"}}


class CountingModel(GenericFakeChatModel):
    pulled: int = 0

    def _stream(self, *args, **kwargs):
        for chunk in super()._stream(*args, **kwargs):
            self.pulled += 1
            yield chunk


def _chain(answer: str):
    llm = CountingModel(messages=iter([AIMessage(content=answer)]))
    history = InMemoryChatMessageHistory()
    retriever = RunnableLambda(lambda _: [Document(page_content="ctx")])
    chain = build_rag_chain(llm, retriever, get_session_history=lambda _sid: history)
    return chain, llm, history


def test_stream_yields_the_answer_and_saves_the_turn():
    chain, _, history = _chain("one two three")
    chunks = list(chain.stream({"input": "q"}, CONFIG))
    assert "".join(c.get("answer", "") for c in chunks) == "one two three"
    assert [m.content for m in history.messages] == ["q", "one two three"]


def test_abandoned_stream_stops_the_model_and_saves_nothing():
    chain, llm, history = _chain("word " * 100)
    stream = chain.stream({"input": "q"}, CONFIG)
    for _ in range(3):  # the context, then two tokens
        next(stream)
    stream.close()
    # The inner streams are only closed once nothing refers to them.
    del stream
    gc.collect()
    assert llm.pulled <= 3
    assert history.messages == []


def test_stream_reports_the_earlier_turns_in_the_prompt():
    llm = GenericFakeChatModel(messages=iter([AIMessage(content=a) for a in "abc"]))
    history = InMemoryChatMessageHistory()
    retriever = RunnableLambda(lambda _: [])
    chain = build_rag_chain(llm, retriever, get_session_history=lambda _sid: history)
    turns = [list(chain.stream({"input": "q"}, CONFIG))[0]["history_turns"] for _ in "abc"]
    assert turns == [0, 1, 2]
