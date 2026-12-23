"""Regenerate src/landing/demo.json, the data behind the landing page's lease.

The lease is a sample written for this page. The passages come from the framework's
own splitter, and the matches and distances from its FAISS store and default embedding
model, so the page shows real retrieval. Only the answers (in Lease.tsx) are written
by hand; check them against the new matches after running this.

    PYTHONPATH=. python frontend/scripts/build_demo.py
"""

import json
import re
import tempfile
from pathlib import Path

from langchain_core.documents import Document

from ragframework.core.chunking import chunk_text
from ragframework.vectorstores.faiss_store import FaissStore

OUT = Path(__file__).resolve().parents[1] / "src/landing/demo.json"

# Smaller than the 1000/100/5 defaults, so that each clause is a passage of its own.
CHUNK_SIZE, CHUNK_OVERLAP, TOP_K = 200, 0, 3

# Two neighbouring clauses must not fit in one chunk together, or the splitter joins them.
LEASE = """\
Parties. This lease is between the landlord and the tenant named on the last page, and binds \
anyone who takes over from either.

Term. The lease runs for twelve months from the start date. After that it continues month by \
month on the same terms.

Rent. Rent of 900 is due on the first of each month, by bank transfer to the account given on \
the last page.

Late payment. If rent is more than five days late, a fee of 25 is added. The landlord sends a \
reminder before adding it.

Increases. The landlord may raise the rent once a year, with two months' written warning, and \
by no more than inflation.

Deposit. The tenant pays a deposit of 900 before moving in. The landlord keeps it in a separate, \
protected account.

Return of deposit. The deposit is paid back within 21 days of moving out, less the cost of \
damage beyond normal wear.

Bills. The tenant pays for electricity, gas, water and internet. The landlord pays the building \
charge and property tax.

Occupants. Only the people named in this lease may live in the home. Adding someone needs the \
landlord's written consent.

Guests. Visitors may stay for up to 14 nights in a row. A longer stay counts as living there \
and needs consent.

Subletting. The tenant may not sublet the home or any room in it, including through short-stay \
websites, without consent.

Animals. One cat or one small dog is allowed with the landlord's written permission. The tenant \
pays for any damage it causes.

Smoking. Smoking is not allowed inside the home or in the shared stairwell. It is allowed on \
the balcony.

Noise. The tenant keeps noise down between ten at night and seven in the morning, and warns \
neighbours before a party.

Use. The home is for living in. Working from home at a desk is fine, but a shop or workshop is \
not permitted.

Repairs by the landlord. The landlord keeps the heating, hot water, plumbing, wiring and roof \
in working order at no charge.

Repairs by the tenant. The tenant replaces light bulbs and batteries, clears blocked sinks, and \
fixes what they break.

Reporting faults. The tenant reports a fault within three days of noticing it. Urgent faults \
are dealt with within 24 hours.

Decorating. The tenant may paint the walls in a light colour, and returns them to white before \
leaving. No wallpaper.

Fixtures. Shelves and pictures may be hung with small nails or screws. Holes must be filled \
before the end of the lease.

Furniture. The oven, fridge and washing machine belong to the landlord and stay in the home. \
The rest is the tenant's own.

Entry. The landlord may come in for repairs or inspection after giving 24 hours' notice, and \
without notice in an emergency.

Keys. The tenant receives two sets of keys. Lost keys are replaced at the tenant's cost, and \
locks may not be changed.

Smoke alarms. The landlord fits a smoke alarm on each floor. The tenant tests them monthly and \
must not take them down.

Rubbish. Household waste goes in the bins behind the building. Large items must be taken to the \
city depot by the tenant.

Insurance. The landlord insures the building. The tenant is advised to insure their own \
belongings, which are not covered.

Ending the lease. The tenant may end this lease with 30 days' notice in writing. The landlord \
must give 60 days.

Breach. If either side breaks this lease, the other must first ask in writing for it to be put \
right within 14 days.

Moving out. The tenant leaves the home clean and empty, returns every key, and gives a \
forwarding address for letters.

Law. This lease follows the law of the place where the home is. Changes to it count only when \
both sides sign them."""

# The second value is a word from the question that must not be in the lease. The page
# says so, to show that search goes by meaning. The first question is shown on load, so
# pick one with a match near the top. NOTES in Lease.tsx has the same order.
QUESTIONS = [
    ("Can I keep a puppy?", "puppy"),
    ("Who fixes the boiler?", "boiler"),
    ("How do I get out of this early?", "early"),
    ("Is there a parking space?", "parking"),
]


def main() -> None:
    chunks = chunk_text([Document(page_content=LEASE)], CHUNK_SIZE, CHUNK_OVERLAP)
    texts = [c.page_content for c in chunks]
    # The page prints the passages one after another, so together they must be the lease.
    if texts != LEASE.split("\n\n"):
        raise SystemExit("The splitter joined or cut a clause. Keep each at 101-200 characters.")
    for i, chunk in enumerate(chunks):
        chunk.metadata = {"id": str(i), "source": "sample lease", "n": i}

    questions = []
    with tempfile.TemporaryDirectory() as tmp:
        store = FaissStore.from_config({"index_path": f"{tmp}/index"})
        store.add_documents(chunks)
        for q, word in QUESTIONS:
            if re.search(rf"\b{word}", LEASE, re.IGNORECASE):
                raise SystemExit(f"'{word}' is in the lease, but the page says it isn't.")
            hits = [d.metadata["n"] for d in store.similarity_search(q, k=TOP_K)]
            # The connector returns no scores, so read them from the FAISS index inside it.
            scored = store._store.similarity_search_with_score(q, k=len(chunks))
            distances = {d.metadata["n"]: round(float(s), 2) for d, s in scored}
            questions.append({
                "q": q,
                "hits": hits,
                "distances": [distances[i] for i in range(len(chunks))],
            })

    data = {"chunks": texts, "questions": questions, "chunkSize": CHUNK_SIZE}
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    for item in questions:
        print(item["q"])
        for n in sorted(range(len(texts)), key=item["distances"].__getitem__)[:6]:
            mark = "*" if n in item["hits"] else " "
            print(f"  {mark} {item['distances'][n]:.2f}  {texts[n][:70]}")
        print(f"    furthest {max(item['distances']):.2f}")


if __name__ == "__main__":
    main()
