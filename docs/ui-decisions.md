# Web UI: design decisions

The landing page and app UI were settled in a two-round debate between a Suggester, who proposed the
design, and a Critic, who attacked it. This records what was contested and why it went the way it did.

| Question | Suggester | Critic | Decision |
|---|---|---|---|
| What does `/` show? | The landing page | Chat: people have it bookmarked, and whoever opens a deployment has already installed it | Landing page until the app has been used in that browser, then chat. The landing page is always at `/about`, and `/` redirects to one or the other. Existing users see it once after upgrading |
| Who is the landing page for? | Developers deciding whether to self-host | People who were handed the URL | Both. "Open the app" comes first, "Run your own" second |
| Keep the cream and serif look? | Replace it: it says nothing about the product | Keep it; later withdrawn | Replaced. Yellow is reserved for retrieved text, on the landing page and in chat |
| Is the marked page a fake demo? | No, it is a labelled diagram | Only acceptable if the chunks and matches are real | Kept, with real output from the splitter and search (`frontend/scripts/build_demo.py`). Answers are written by hand and the caption says so. The text was a README excerpt; now a sample lease (see the review below) |
| Fonts | IBM Plex | No third-party requests, no new packages | Three WOFF2 files in the repository, with their licence |
| Remember the API key? | Opt-in, in `sessionStorage` | Accepted, if the exposure is stated | Off by default, with the trade-off written next to the checkbox |
| Render Markdown? | Yes | Yes, but no links or images: a document could trick the model into leaking data through a URL | A small hand-written subset, now with nested lists, tables and italics. Links stay plain text |
| Several uploads at once? | Yes | Only once status checks stop reporting false failures | Yes, one at a time, with slower checks that treat a rate limit as "wait" |

## Where the result differs from what both agreed

- **The landing page shares the app's state.** Both wanted it outside. Then clicking the logo would
  have erased the conversation and any running uploads. It still makes no API calls.
- **One backend change.** Both wanted none. Testing Stop showed that an abandoned answer kept
  generating to the end and delayed the next question by about 12 seconds. See
  `ragframework/core/generation.py`.

## Rules to keep

- No claim on the landing page that the README or code doesn't support. In particular, passages are
  what the model was given, not citations, and questions do go to Google.
- No requests to third parties from any page.
- The landing page stays a separate chunk under 15 KB gzipped, with no runtime dependencies of its own.
- Not included on purpose: dark mode, a chat history list, accounts, and editable server settings. The
  API supports none of the last three.

## Critic review of the finished UI

A second Critic used the built app at 1440px and 320px, with a stand-in for the language model, and
reproduced each problem before fixing it. Most important first.

| Criticism | Evidence | Change |
|---|---|---|
| A long answer left the reader at its end, with the passages scrolled away, which defeats "passages beside the answer" | After a 12-paragraph answer the question was 860px above the window | The newest question goes to the top of the page and stays there. The view no longer follows the text as it arrives |
| Dropping a PDF beside the drop zone threw the app away | The browser's default, opening the file, was not prevented | File drops outside the zone are refused on every page |
| Uploads refused for want of a key stayed failed after one was entered | Two PDFs still said "Failed" after a valid key was entered | They are sent again |
| Nested lists were flattened, which changes what an answer says | Reasons listed under "Landlord" became a separate list | Lists nest. Tables and italics are drawn too |
| Back from the chat could not return to the landing page on a first visit | `/` had started redirecting to the chat | `/` always redirects, so the landing page has its own history entry |
| The landing demo only made sense to people who already run the project | It quoted cache and file-locking notes from the README | A sample lease. Still real splitter and search output, still labelled. The introduction now says what the app does before what it is built with |
| New chat squeezed the question box on phones | 88px wide at 320px, with a wrapped placeholder | It is an icon there, with its name kept for screen readers |
| Returning to the chat showed the oldest question, and a half-written one was gone | Scroll position 0 of 4410 | It opens at the newest question and keeps the draft |
| Passage text sat inside a button | The whole passage was one button, so clicking its open text closed it | An open passage is ordinary text, and an arrow shows that it opens |
| Every page had the same title, `/about#run` did not reach its section, and the key dialog assumed the reader runs the server | | Fixed |

Left alone, and why:

- **New chat does not ask first.** It cannot be undone, but asking every time would punish the common case.
- **Forget key leaves the conversation on screen.** Someone may still want to read it. On a shared
  computer, reload the page to clear it.
- **Changing to another key keeps the conversation on screen**, but the server starts a new history for
  that key, so follow-up questions lose their context. Rare, and worth fixing if keys are ever switched
  routinely.
- **The look, the section order and the fonts.** No problem found that evidence would support.

Not tested: answers from the real Gemini model, a real screen reader, and Safari or Firefox.
