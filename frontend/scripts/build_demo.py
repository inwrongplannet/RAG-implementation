"""Regenerate src/landing/demo.json, the data behind the landing page's marked page.

The lease is a sample written for this page. The chunks come from the framework's
own splitter and the matches from its FAISS store and default embedding model, so
the page shows real retrieval. Only the answers (in MarkedPage.tsx) are written by
hand; check them against the new matches after running this.

    PYTHONPATH=. python frontend/scripts/build_demo.py
"""

import json
import tempfile
from pathlib import Path

from langchain_core.documents import Document

from ragframework.core.chunking import chunk_text
from ragframework.vectorstores.faiss_store import FaissStore

OUT = Path(__file__).resolve().parents[1] / "src/landing/demo.json"

# Smaller than the 1000/100 defaults so that several chunks fit on one short page.
CHUNK_SIZE, CHUNK_OVERLAP, TOP_K = 200, 50, 2

LEASE = """\
Notice. The tenant may end this lease by giving 30 days' notice in writing. The landlord must \
give 60 days.

Pets. One cat or small dog is allowed with the landlord's written permission. The tenant pays \
for any damage it causes.

Repairs. The landlord repairs the heating, plumbing and wiring. The tenant reports faults \
within three days and replaces light bulbs.

Rent. Rent of 900 is due on the first of each month. After five days a late fee of 25 is added.

Deposit. The deposit is returned within 21 days of moving out, less the cost of any damage \
beyond normal wear."""
QUESTIONS = [
    "How much notice do I have to give?",
    "Can I keep a dog?",
    "Who fixes the boiler?",
]


def main() -> None:
    chunks = chunk_text([Document(page_content=LEASE)], CHUNK_SIZE, CHUNK_OVERLAP)
    texts = [c.page_content for c in chunks]
    # The page prints the chunks one after another, so together they must be the lease.
    if "\n\n".join(texts) != LEASE:
        raise SystemExit("Chunks overlap or split a paragraph; keep paragraphs under CHUNK_SIZE.")
    for i, chunk in enumerate(chunks):
        chunk.metadata = {"id": str(i), "source": "sample lease", "n": i}

    with tempfile.TemporaryDirectory() as tmp:
        store = FaissStore.from_config({"index_path": f"{tmp}/index"})
        store.add_documents(chunks)
        questions = [
            {"q": q, "hits": [d.metadata["n"] for d in store.similarity_search(q, k=TOP_K)]}
            for q in QUESTIONS
        ]

    data = {"chunks": texts, "questions": questions, "chunkSize": CHUNK_SIZE}
    OUT.write_text(json.dumps(data, indent=2) + "\n")
    print(json.dumps(data, indent=2))


if __name__ == "__main__":
    main()
