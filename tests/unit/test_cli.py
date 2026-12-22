
import pytest

from ragframework import cli
from ragframework.cli import build_parser
from ragframework.core.generation import build_rag_chain as _real_build_chain


class TestCLIParser:
    def test_parser_has_all_subcommands(self):
        parser = build_parser()
        subcommands = {a.dest for a in parser._actions if hasattr(a, 'choices') and a.choices}
        if subcommands:
            choices = set()
            for a in parser._actions:
                if hasattr(a, 'choices') and a.choices:
                    choices.update(a.choices.keys())
            assert choices == {'index', 'clear', 'query', 'info', 'serve', 'worker'}

    def test_index_requires_paths(self):
        with pytest.raises(SystemExit):
            build_parser().parse_args(['index'])

    def test_index_multiple_paths_and_chunk_params(self):
        args = build_parser().parse_args(
            ['index', 'a.pdf', 'docs', '--chunk-size', '500', '--chunk-overlap', '50'])
        assert args.paths == ['a.pdf', 'docs']
        assert args.chunk_size == 500
        assert args.chunk_overlap == 50

    def test_query_options(self):
        args = build_parser().parse_args(
            ['query', 'what?', '--top-k', '3', '--session-id', 's1'])
        assert (args.question, args.top_k, args.session_id) == ('what?', 3, 's1')

    def test_query_requires_question(self):
        with pytest.raises(SystemExit):
            build_parser().parse_args(['query'])

    def test_clear_yes_flag(self):
        assert build_parser().parse_args(['clear']).yes is False
        assert build_parser().parse_args(['clear', '--yes']).yes is True

    def test_info_subcommand(self):
        assert build_parser().parse_args(['info']).command == 'info'

    def test_serve_subcommand(self):
        parser = build_parser()
        args = parser.parse_args(['serve'])
        assert args.command == 'serve'

    def test_worker_subcommand(self):
        parser = build_parser()
        args = parser.parse_args(['worker'])
        assert args.command == 'worker'

    def test_no_args_exits(self):
        parser = build_parser()
        with pytest.raises(SystemExit):
            parser.parse_args([])


# ---------------------------------------------------------------------------
# Command behaviour (mock vector store / chain; no network, no real embeddings)
# ---------------------------------------------------------------------------

class _FakeEmbeddings:
    def embed_documents(self, texts):
        return [[float(len(t)), 1.0] for t in texts]


@pytest.fixture
def env(monkeypatch, tmp_path):
    from tests.conftest import MockChain, MockChatModel, MockVectorStore

    monkeypatch.setenv("CACHE_BACKEND", "memory")
    monkeypatch.setenv("MEMORY_BACKEND", "memory")
    monkeypatch.setenv("LLM_CONFIG__API_KEY", "sk-super-secret-key")
    monkeypatch.setenv("LLM_CONFIG__MODEL", "test-model")
    monkeypatch.setenv("VECTOR_STORE_CONFIG__INDEX_PATH", str(tmp_path / "idx"))
    monkeypatch.chdir(tmp_path)
    for fn in ("setup_tracing", "setup_metrics", "configure_logging"):
        monkeypatch.setattr(cli, fn, lambda *a, **k: None)
    vs = MockVectorStore()
    monkeypatch.setattr(cli, "_get_store", lambda s: vs)
    monkeypatch.setattr(cli, "_get_llm", lambda s: MockChatModel())
    monkeypatch.setattr("ragframework.core.generation.build_rag_chain",
                        lambda *a, **k: MockChain())
    monkeypatch.setattr("ragframework.cache.get_cache",
                        lambda s: __import__("ragframework.cache.memory_cache",
                                             fromlist=["x"]).MemoryCache())
    # Avoid loading a HF model during ingestion.
    monkeypatch.setattr("langchain_huggingface.HuggingFaceEmbeddings",
                        lambda **kw: _FakeEmbeddings())
    return vs


class TestIndexCommand:
    def test_indexes_files_and_directories(self, env, sample_pdfs, capsys):
        rc = cli.main(["index", str(sample_pdfs)])
        out = capsys.readouterr().out
        assert rc == 0
        assert set(env.list_documents()) == {"doc1.pdf", "doc2.pdf", "doc3.pdf"}
        assert "OK    doc1.pdf:" in out and "3 file(s)" in out

    def test_source_is_filename_not_path(self, env, sample_pdfs):
        cli.main(["index", str(sample_pdfs / "doc1.pdf")])
        assert list(env.list_documents()) == ["doc1.pdf"]

    def test_corrupt_pdf_fails_nonzero_but_others_indexed(self, env, sample_pdfs, capsys):
        bad = sample_pdfs / "bad.pdf"
        bad.write_bytes(b"not a pdf")
        rc = cli.main(["index", str(sample_pdfs)])
        captured = capsys.readouterr()
        assert rc == 1
        assert "FAIL  bad.pdf" in captured.err
        assert "bad.pdf" not in env.list_documents()
        assert "doc1.pdf" in env.list_documents()

    def test_missing_path_and_non_pdf(self, env, tmp_path, capsys):
        (tmp_path / "x.txt").write_text("hi")
        rc = cli.main(["index", "nope.pdf", str(tmp_path / "x.txt")])
        err = capsys.readouterr().err
        assert rc == 1
        assert "no such file" in err and "not a PDF" in err
        assert env.list_documents() == {}

    def test_empty_directory_fails(self, env, tmp_path):
        (tmp_path / "empty").mkdir()
        assert cli.main(["index", str(tmp_path / "empty")]) == 1


class TestQueryCommand:
    def test_streams_answer_and_sources(self, env, capsys):
        from langchain_core.documents import Document
        env.add_documents([Document(page_content="x", metadata={
            "id": "1", "source": "a.pdf", "page": 2})])
        rc = cli.main(["query", "hello?", "--top-k", "1", "--session-id", "s"])
        out = capsys.readouterr().out
        assert rc == 0
        assert "Mock answer response" in out
        assert "[1] a.pdf, page 3" in out

    def test_real_chain_streams_and_stores_history(self, env, monkeypatch, capsys):
        from langchain_core.documents import Document
        from langchain_core.language_models.fake_chat_models import FakeListChatModel

        import ragframework.memory as memory
        monkeypatch.setattr(
            "ragframework.core.generation.build_rag_chain", _real_build_chain)
        llm = FakeListChatModel(responses=["Real chain ok"])
        monkeypatch.setattr(cli, "_get_llm", lambda s: llm)
        monkeypatch.setattr(memory, "_memory_instance", None)
        env.add_documents([Document(page_content="ctx", metadata={"id": "1", "source": "a.pdf"})])
        assert cli.main(["query", "hi?", "--session-id", "sess"]) == 0
        assert "Real chain ok" in capsys.readouterr().out
        from ragframework.config import Settings
        assert len(memory.get_memory(Settings()).get_history("sess").messages) == 2

    def test_empty_index_fails(self, env, capsys):
        assert cli.main(["query", "hello?"]) == 1
        assert "No documents" in capsys.readouterr().err


class TestClearCommand:
    def _seed(self, env):
        from langchain_core.documents import Document
        env.add_documents([
            Document(page_content="x", metadata={"id": "1", "source": "a.pdf"}),
            Document(page_content="y", metadata={"id": "2", "source": "b.pdf"}),
        ])

    def test_refuses_non_interactive_without_yes(self, env, monkeypatch, capsys):
        self._seed(env)
        monkeypatch.setattr("sys.stdin.isatty", lambda: False)
        assert cli.main(["clear"]) == 1
        assert "--yes" in capsys.readouterr().err
        assert len(env.list_documents()) == 2

    def test_yes_clears(self, env):
        self._seed(env)
        assert cli.main(["clear", "--yes"]) == 0
        assert env.list_documents() == {}

    def test_interactive_confirm_and_decline(self, env, monkeypatch):
        self._seed(env)
        monkeypatch.setattr("sys.stdin.isatty", lambda: True)
        monkeypatch.setattr("builtins.input", lambda _: "n")
        assert cli.main(["clear"]) == 1
        assert len(env.list_documents()) == 2
        monkeypatch.setattr("builtins.input", lambda _: "y")
        assert cli.main(["clear"]) == 0
        assert env.list_documents() == {}

    def test_empty_index_ok(self, env):
        assert cli.main(["clear"]) == 0


class TestInfoCommand:
    def test_info_output_has_no_secrets(self, env, capsys):
        from langchain_core.documents import Document
        env.add_documents([Document(page_content="x", metadata={"id": "1", "source": "a.pdf"})])
        assert cli.main(["info"]) == 0
        out = capsys.readouterr().out
        assert "faiss" in out and "test-model" in out and "google_genai" in out
        assert "Documents:        1" in out and "Chunks:           1" in out
        assert "Auth enabled:     False" in out and "Async ingestion:  False" in out
        assert "sk-super-secret-key" not in out


def test_unknown_command_exits_with_usage(capsys):
    with pytest.raises(SystemExit) as e:
        cli.main(["bogus"])
    assert e.value.code == 2


def test_main_py_propagates_exit_code(tmp_path):
    """``python main.py`` must exit non-zero when a command fails."""
    import subprocess
    import sys
    from pathlib import Path

    main_py = Path(__file__).resolve().parents[2] / "main.py"
    result = subprocess.run(
        [sys.executable, str(main_py), "index", str(tmp_path / "missing.pdf")],
        cwd=tmp_path, capture_output=True,
    )
    assert result.returncode == 1
