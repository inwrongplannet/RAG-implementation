import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import Logo from '../components/Logo'
import { useTitle } from '../lib/useTitle'
import MarkedPage from './MarkedPage'

const REPO = 'https://github.com/inwrongplannet/RAG-implementation'

export default function LandingPage() {
  useTitle()
  useEffect(() => {
    // This page loads after the browser has already looked for the #section.
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' })
  }, [])

  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <span className="flex items-center gap-2.5 font-semibold">
          <Logo />
          RAG Framework
        </span>
        <a href={REPO} className="link">GitHub</a>
      </header>

      <main>
        <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6 sm:pt-16">
          <h1 className="max-w-4xl text-[clamp(2.25rem,6vw,4rem)] leading-[1.08] tracking-[-0.02em]">
            Ask your PDFs. See the passages behind the answer.
          </h1>
          <p className="mt-5 max-w-2xl text-pretty text-lg text-muted sm:text-xl">
            Upload PDFs, ask a question, and read the answer next to the text it was based on. Open
            source, on your own server, with Google Gemini writing the answers.
          </p>
          <div className="mt-7 mb-14 flex flex-wrap gap-3">
            <Link to="/chat" className="btn btn-primary">Open the app</Link>
            <a href="#run" className="btn">Run your own</a>
          </div>
          <MarkedPage />
        </div>

        <Section title="What stays with you, and what doesn't" tone="paper">
          <div className="grid gap-10 md:grid-cols-2">
            <div>
              <h3 className="text-lg">Stays on your infrastructure</h3>
              <ul className="mt-3 space-y-2.5">
                <li>The index: extracted text and its vectors.</li>
                <li>Embedding. The model is downloaded once, then runs locally.</li>
                <li>Chat history and cached answers.</li>
                <li>Your PDFs. The uploaded file is deleted once it has been indexed.</li>
              </ul>
            </div>
            <div>
              <h3 className="text-lg">Goes to Google Gemini with each question</h3>
              <ul className="mt-3 space-y-2.5">
                <li>The question.</li>
                <li>The passages retrieved for it.</li>
                <li>The earlier turns of that chat.</li>
              </ul>
              <p className="mt-4 text-muted">
                If a document must never reach Google, don't index it here.
              </p>
            </div>
          </div>
        </Section>

        <Section title="Change the vector store in your settings">
          <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
            <div className="min-w-0">
              <h3 className="text-lg">FAISS, the default</h3>
              <p className="mt-1 text-muted">Files on disk, for a single host.</p>
              <Code label="FAISS settings">{`VECTOR_STORE=faiss
VECTOR_STORE_CONFIG__INDEX_PATH=index_store/faiss_index`}</Code>
            </div>
            <div className="min-w-0">
              <h3 className="text-lg">Qdrant</h3>
              <p className="mt-1 text-muted">A server that several hosts can share.</p>
              <Code label="Qdrant settings">{`VECTOR_STORE=qdrant
VECTOR_STORE_CONFIG__URL=http://localhost:6333`}</Code>
            </div>
          </div>
          <p className="mt-6 max-w-2xl">
            Switching doesn't move your data, so index your documents again afterwards. To use something
            else, write a connector class and register it:{' '}
            <a href={`${REPO}/blob/main/CONTRIBUTING.md`} className="link">how to add a connector</a>.
          </p>
        </Section>

        <Section title="Use it over HTTP or from the terminal too" tone="paper">
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
            <div className="min-w-0">
              <h3 className="text-lg">HTTP</h3>
              <p className="mt-1 text-muted">Answers stream as server-sent events. Passages come last.</p>
              <Code label="HTTP example">{`curl -N localhost:8000/v1/query \\
  -H "Authorization: Bearer $KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "What is the notice period?",
       "session_id": "demo"}'

data: {"type": "token", "content": "Thirty"}
data: {"type": "token", "content": " days."}
data: {"type": "metadata", "sources": [...],
       "cached": false}`}</Code>
            </div>
            <div className="min-w-0">
              <h3 className="text-lg">Terminal</h3>
              <p className="mt-1 text-muted">Same index and settings, no server needed.</p>
              <Code label="Terminal example">{`$ ragframework index contracts/
OK    lease.pdf: 42 chunks
Indexed 1 file(s), 42 chunks; 0 failed.

$ ragframework query "What is the notice period?"
Thirty days.

Sources:
  [1] lease.pdf, page 7
  [2] lease.pdf, page 2`}</Code>
            </div>
          </div>
        </Section>

        <Section title="Run your own" id="run">
          <p className="max-w-2xl">
            You need Docker and a Gemini API key. The first build takes a while, because it downloads
            PyTorch for the embedding model.
          </p>
          <ol className="mt-6 max-w-3xl space-y-8">
            <li>
              <h3 className="text-lg">1. Get the code</h3>
              <Code label="Clone commands">{`git clone ${REPO}.git
cd RAG-implementation
cp .env.example .env`}</Code>
            </li>
            <li>
              <h3 className="text-lg">2. Put two keys in .env</h3>
              <p className="mt-1 text-muted">
                Your Gemini key, and one you make up that people will use to sign in here. Make it long and
                random.
              </p>
              <Code label="Settings to add">{`LLM_CONFIG__API_KEY=your-gemini-key
API_KEYS={"your-own-long-random-key":["query","ingest"]}`}</Code>
            </li>
            <li>
              <h3 className="text-lg">3. Start it</h3>
              <Code label="Start command">{`docker compose -f docker/docker-compose.yml up --build`}</Code>
              <p className="mt-3">
                Then open <code className="font-mono text-[0.95em]">http://localhost:3000</code> and enter the
                key you made up.
              </p>
            </li>
          </ol>
          <p className="mt-8">
            Prefer not to use Docker? The <a href={`${REPO}#readme`} className="link">README</a> covers a
            native setup.
          </p>
        </Section>

        <Section title="Know before you deploy" tone="paper">
          <dl className="grid gap-x-10 gap-y-7 md:grid-cols-2">
            <Fact term="PDFs with real text">
              Other formats aren't supported, and scanned pages without a text layer can't be read.
            </Fact>
            <Fact term="Gemini only">
              It is the one language model that ships today. Others need a connector.
            </Fact>
            <Fact term="One shared library">
              Every key sees the same documents. Chat history is separate for each key, not for each person.
            </Fact>
            <Fact term="Passages are not proof">
              They are what the model was given to work from. It can still misread them, so check what
              matters.
            </Fact>
          </dl>
        </Section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-4 py-10 sm:px-6">
        <span className="mr-auto">RAG Framework is free under the MIT licence.</span>
        <a href={REPO} className="link">Source code</a>
        <a href={`${REPO}/blob/main/CONTRIBUTING.md`} className="link">Contributing</a>
        <Link to="/chat" className="link">Open the app</Link>
      </footer>
    </>
  )
}

function Section({ title, id, tone, children }: {
  title: string
  id?: string
  tone?: 'paper'
  children: ReactNode
}) {
  return (
    <section id={id} className={tone === 'paper' ? 'bg-paper' : ''}>
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
        <h2 className="mb-8 max-w-3xl text-3xl leading-tight tracking-[-0.01em] sm:text-4xl">{title}</h2>
        {children}
      </div>
    </section>
  )
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-lg font-semibold">{term}</dt>
      <dd className="mt-1 max-w-md">{children}</dd>
    </div>
  )
}

/** Focusable, so that a long line can be scrolled from the keyboard. */
function Code({ label, children }: { label: string; children: string }) {
  return (
    <pre tabIndex={0} role="group" aria-label={label} className="code mt-3">
      {children}
    </pre>
  )
}
