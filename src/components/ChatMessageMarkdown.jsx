import { memo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { Copy, Check } from 'lucide-react'
import { repairMojibakeText } from '../../mobile/src/utils/formatters'
import 'katex/dist/katex.min.css'

const isSafeHref = (rawHref) => {
  const val = String(rawHref || '').trim()
  if (!val) return false
  if (val.startsWith('#') || (val.startsWith('/') && !val.startsWith('//'))) return true
  try {
    const parsed = new URL(val)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

const normalizeMarkdownMath = (text) => {
  if (!text) return ''
  let cleaned = repairMojibakeText(text)
    .replace(/\r\n/g, '\n')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')

  // Normalize \[...\] and \(...\) delimiters outside fenced/inline code (including unclosed code blocks mid-stream)
  const parts = cleaned.split(/(```[\s\S]*?(?:```|$)|`[^`\n]+`)/g)
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i]
      .replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => `$$\n${inner.trim()}\n$$`)
      .replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => `$${inner.trim()}$`)
  }
  return parts.join('').trim()
}

function CodeBlock({ language, value }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="md-code-block">
      <div className="md-code-header">
        <span className="md-code-lang">{language ? language.toUpperCase() : 'CODE'}</span>
        <button
          type="button"
          className="md-code-copy-btn"
          onClick={handleCopy}
          title="Copy code"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="md-code-pre">
        <code>{value}</code>
      </pre>
    </div>
  )
}

const ChatMessageMarkdown = memo(function ChatMessageMarkdown({ content }) {
  const normalized = normalizeMarkdownMath(content)
  if (!normalized) return null

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || '')
            const raw = String(children).replace(/\n$/, '')
            const isBlock = Boolean(match) || raw.includes('\n')
            if (isBlock) {
              return <CodeBlock language={match?.[1] || ''} value={raw} />
            }
            return (
              <code className="md-inline-code" {...props}>
                {children}
              </code>
            )
          },
          pre({ children }) {
            return <>{children}</>
          },
          table({ children }) {
            return (
              <div className="md-table-wrap">
                <table className="md-table">{children}</table>
              </div>
            )
          },
          a({ href, children }) {
            if (!isSafeHref(href)) {
              return <span className="md-link">{children}</span>
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer" className="md-link">
                {children}
              </a>
            )
          }
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  )
})

export default ChatMessageMarkdown
