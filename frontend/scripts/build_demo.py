"""Regenerate src/landing/demo.json, the data behind the landing page's marked page.

The chunk boundaries come from the framework's own splitter and the matches from
its FAISS store and default embedding model, so the page shows real retrieval.
Only the answers (in MarkedPage.tsx) are written by hand; check them against the
new matches after running this.

    PYTHONPATH=. python frontend/scripts/build_demo.py
"""

import json
import re
import tempfile
from pathlib import Path

from langchain_core.documents import Document

from ragframework.core.chunking import chunk_text
from ragframework.vectorstores.faiss_store import FaissStore

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend/src/landing/demo.json"

# Smaller than the 1000/100 defaults so that several chunks fit on one short page.
CHUNK_SIZE, CHUNK_OVERLAP, TOP_K = 200, 50, 2

# Each paragraph is looked up in the README by how it starts.
PARAGRAPHS = [
    "RAG Framework is a distributable",
    "Query cache TTL in seconds.",
    "The file name is stored as the document source",
    "Switching stores does not move data",
    "Sessions belong to API keys, not people.",
    "FAISS file locking is single-host only.",
]
QUESTIONS = [
    "What happens if I index the same file name twice?",
    "Can someone else read my chat history?",
    "Can I run replicas on more than one host?",
]


def plain(markdown: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", markdown)
    text = re.sub(r"(\*\*|`)", "", text)
    return re.sub(r"(?<!\n)\n[ \t]*(?!\n)", " ", text)


def excerpt() -> str:
    readme = plain((ROOT / "README.md").read_text())
    out = []
    for start in PARAGRAPHS:
        at = readme.index(start)
        end = re.compile(r"\n\n| \||$").search(readme, at).start()
        out.append(readme[at:end].strip().removesuffix(" It supplies:"))
    return "\n\n".join(out)


def main() -> None:
    text = excerpt()
    chunks = chunk_text([Document(page_content=text)], CHUNK_SIZE, CHUNK_OVERLAP)
    ranges, cursor = [], 0
    for i, chunk in enumerate(chunks):
        start = text.index(chunk.page_content, cursor)
        ranges.append([start, start + len(chunk.page_content)])
        cursor = start + 1
        chunk.metadata = {"id": str(i), "source": "README", "n": i}

    with tempfile.TemporaryDirectory() as tmp:
        store = FaissStore.from_config({"index_path": f"{tmp}/index"})
        store.add_documents(chunks)
        questions = [
            {"q": q, "hits": [d.metadata["n"] for d in store.similarity_search(q, k=TOP_K)]}
            for q in QUESTIONS
        ]

    data = {
        "text": text,
        "chunks": ranges,
        "questions": questions,
        "chunkSize": CHUNK_SIZE,
        "chunkOverlap": CHUNK_OVERLAP,
        "topK": TOP_K,
    }
    OUT.write_text(json.dumps(data, indent=2) + "\n")
    for i, (a, b) in enumerate(ranges):
        print(i, (a, b), repr(text[a:b]))
    print(questions)


if __name__ == "__main__":
    main()
