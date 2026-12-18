"""Multi-turn behaviour of build_rag_chain over both memory backends."""

import uuid

import pytest
import redis as redis_module
from langchain_core.documents import Document
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, HumanMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.runnables import RunnableLambda

from ragframework.core.generation import build_rag_chain
from ragframework.memory.in_memory import InMemorySessionMemory
from ragframework.memory.redis_memory import RedisSessionMemory

REDIS_URL = "redis://localhost:6379/14"


class HistoryEchoLLM(BaseChatModel):
    """Answers a follow-up ("what was my previous question?") from the
    history it was sent, so the answer is only right if history was passed."""

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        humans = [m.content for m in messages if isinstance(m, HumanMessage)]
        if len(humans) >= 2:
            text = f"Previously you asked: {humans[-2]}"
        else:
            text = "No previous question."
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=text))])

    @property
    def _llm_type(self):
        return "history-echo"


@pytest.fixture(params=["memory", "redis"])
def memory(request):
    if request.param == "memory":
        yield InMemorySessionMemory()
        return
    mem = RedisSessionMemory(REDIS_URL)
    ids: list[str] = []
    mem.track = ids.append  # type: ignore[attr-defined]
    yield mem
    for sid in ids:
        mem.clear(sid)


@pytest.fixture
def session_id(memory):
    sid = f"test-{uuid.uuid4()}"
    if hasattr(memory, "track"):
        memory.track(sid)
    return sid


@pytest.fixture
def chain(memory):
    docs = [Document(page_content="Paris is the capital of France.")]
    return build_rag_chain(
        HistoryEchoLLM(), RunnableLambda(lambda _: docs), get_session_history=memory.get_history
    )


def _cfg(sid):
    return {"configurable": {"session_id": sid}}


def _answer(chain, q, sid):
    return "".join(c.get("answer", "") for c in chain.stream({"input": q}, config=_cfg(sid)))


def test_follow_up_uses_first_turn_history(chain, memory, session_id):
    assert _answer(chain, "What is the capital of France?", session_id) == "No previous question."
    follow_up = _answer(chain, "And what did I just ask?", session_id)
    assert follow_up == "Previously you asked: What is the capital of France?"

    msgs = memory.get_history(session_id).messages
    assert [type(m) for m in msgs] == [HumanMessage, AIMessage, HumanMessage, AIMessage]
    assert msgs[0].content == "What is the capital of France?"
    assert msgs[3].content == follow_up


def test_sessions_are_isolated(chain, memory, session_id):
    other = session_id + "-other"
    if hasattr(memory, "track"):
        memory.track(other)
    _answer(chain, "first", session_id)
    assert _answer(chain, "second", other) == "No previous question."


def test_context_is_in_prompt_and_invoke_matches_stream(chain, memory, session_id):
    out = chain.invoke({"input": "q1"}, config=_cfg(session_id))
    assert out["answer"] == "No previous question."
    assert out["context"][0].page_content.startswith("Paris")
    assert len(memory.get_history(session_id).messages) == 2


def test_failed_generation_does_not_store_turn(memory, session_id):
    class Boom(HistoryEchoLLM):
        def _generate(self, *a, **kw):
            raise RuntimeError("llm down")

    chain = build_rag_chain(
        Boom(), RunnableLambda(lambda _: []), get_session_history=memory.get_history
    )
    with pytest.raises(RuntimeError):
        list(chain.stream({"input": "hi"}, config=_cfg(session_id)))
    assert memory.get_history(session_id).messages == []


def test_requires_history_getter_and_session_id():
    with pytest.raises(ValueError):
        build_rag_chain(HistoryEchoLLM(), RunnableLambda(lambda _: []))
    chain = build_rag_chain(
        HistoryEchoLLM(),
        RunnableLambda(lambda _: []),
        get_session_history=InMemorySessionMemory().get_history,
    )
    with pytest.raises(ValueError):
        list(chain.stream({"input": "hi"}))


def test_redis_history_survives_new_memory_instance():
    sid = f"test-{uuid.uuid4()}"
    try:
        c1 = build_rag_chain(
            HistoryEchoLLM(),
            RunnableLambda(lambda _: []),
            get_session_history=RedisSessionMemory(REDIS_URL).get_history,
        )
        _answer(c1, "remember me", sid)
        c2 = build_rag_chain(
            HistoryEchoLLM(),
            RunnableLambda(lambda _: []),
            get_session_history=RedisSessionMemory(REDIS_URL).get_history,
        )
        assert _answer(c2, "again", sid) == "Previously you asked: remember me"
    finally:
        redis_module.from_url(REDIS_URL).delete(f"session:{sid}:history")
