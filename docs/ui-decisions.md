# Web UI: design decisions

The landing page and app UI were settled in a two-round debate between a Suggester, who proposed the
design, and a Critic, who attacked it. This records what was contested and why it went the way it did.

| Question | Suggester | Critic | Decision |
|---|---|---|---|
| What does `/` show? | The landing page | Chat: people have it bookmarked, and whoever opens a deployment has already installed it | Landing page until the app has been used in that browser, then chat. The landing page is always at `/about`. Existing users see it once after upgrading |
| Who is the landing page for? | Developers deciding whether to self-host | People who were handed the URL | Both. "Open the app" comes first, "Run your own" second |
| Keep the cream and serif look? | Replace it: it says nothing about the product | Keep it; later withdrawn | Replaced. Yellow is reserved for retrieved text, on the landing page and in chat |
| Is the marked page a fake demo? | No, it is a labelled diagram | Only acceptable if the chunks and matches are real | Kept, with real output from the splitter and search (`frontend/scripts/build_demo.py`). Answers are written by hand and the caption says so |
| Fonts | IBM Plex | No third-party requests, no new packages | Three WOFF2 files in the repository, with their licence |
| Remember the API key? | Opt-in, in `sessionStorage` | Accepted, if the exposure is stated | Off by default, with the trade-off written next to the checkbox |
| Render Markdown? | Yes | Yes, but no links or images: a document could trick the model into leaking data through a URL | A small hand-written subset. Links stay plain text |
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
