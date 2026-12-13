"""
Lightweight real-time date & web-search grounding for EngiBot.
Prevents outdated pre-cutoff responses when users ask about recent versions,
2025/2026+ releases, updated standards, or current engineering facts.
Zero extra dependencies: uses `requests` + Python standard library.
"""
from datetime import datetime, timezone
import html
import os
import re
from typing import Dict, List, Optional
import urllib.parse
import requests


_GREETING_RE = re.compile(r"^\s*(hi|hello|hey|good\s+(morning|afternoon|evening)|thanks?|thank\s+you|ok|okay)\W*$", re.IGNORECASE)

_TEMPORAL_TRIGGER_RE = re.compile(
    r"\b("
    r"latest|newest|recent|recently|current|currently|today|nowadays|this\s+year|this\s+month|"
    r"updated|up[\s-]to[\s-]date|new\s+version|latest\s+version|current\s+version|"
    r"release\s+notes?|latest\s+release|changelog|breaking\s+changes?|what'?s\s+new|right\s+now|"
    r"as\s+of|amended|amendment|revision|deprecated|pricing|price\s+of|news|announcement|"
    r"202[5-9]|203\d"
    r")\b",
    re.IGNORECASE,
)

_MODERN_TECH_TRIGGER_RE = re.compile(
    r"\b("
    r"gemini\s*3(?:\.\d+)?|gemini\s*4|gemma\s*4|qwen\s*3(?:\.\d+)?|claude\s*[45](?:\.\d+)?|"
    r"gpt[\s-]?5|gpt[\s-]?oss|llama\s*4|deepseek\s*v?4(?:\.\d+)?|nemotron\s*3(?:\.\d+)?|muse\s*ember|"
    r"python\s*3\.1[3-9]|node(?:\.?js)?\s*2[2-9]|react\s*19|vite\s*[6-9]|cuda\s*1[3-9]"
    r")\b",
    re.IGNORECASE,
)


def get_current_date_str(now: Optional[datetime] = None) -> str:
    """Return a clean human-readable UTC date such as 'December 13, 2026'."""
    dt = now or datetime.now(timezone.utc)
    return f"{dt.strftime('%B')} {dt.day}, {dt.year}"


def needs_live_web_grounding(message: str) -> bool:
    """Detect queries that ask for recent, versioned, or post-cutoff information."""
    text = (message or "").strip()
    if len(text) < 6 or _GREETING_RE.match(text):
        return False
    return bool(_TEMPORAL_TRIGGER_RE.search(text) or _MODERN_TECH_TRIGGER_RE.search(text))


def _strip_html(raw: str) -> str:
    cleaned = re.sub(r"<[^>]+>", " ", raw or "")
    cleaned = html.unescape(cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def _unwrap_ddg_url(href: str) -> str:
    url = html.unescape((href or "").strip())
    if url.startswith("//"):
        url = f"https:{url}"
    if "duckduckgo.com/l/?" in url:
        parsed = urllib.parse.urlparse(url)
        qs = urllib.parse.parse_qs(parsed.query)
        target = (qs.get("uddg") or [None])[0]
        if target:
            return target
    return url


def _parse_duckduckgo_html(raw_html: str, max_results: int = 4) -> List[Dict[str, str]]:
    results: List[Dict[str, str]] = []
    if not raw_html:
        return results

    blocks = raw_html.split('class="result__title"')
    for block in blocks[1:]:
        title_match = re.search(
            r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>',
            block,
            re.IGNORECASE | re.DOTALL,
        )
        if not title_match:
            continue
        snippet_match = re.search(
            r'class="result__snippet"[^>]*>(.*?)</(?:a|div|span)>',
            block,
            re.IGNORECASE | re.DOTALL,
        )
        title = _strip_html(title_match.group(2))[:180]
        url = _unwrap_ddg_url(title_match.group(1))[:300]
        snippet = _strip_html(snippet_match.group(1) if snippet_match else "")[:420]
        if title and (snippet or url):
            results.append({"title": title, "url": url, "snippet": snippet, "source": "web"})
        if len(results) >= max_results:
            break
    return results


def _search_duckduckgo(query: str, max_results: int = 4, timeout: float = 3.5) -> List[Dict[str, str]]:
    try:
        res = requests.post(
            "https://html.duckduckgo.com/html/",
            data={"q": query[:260]},
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
            timeout=timeout,
        )
        if res.status_code != 200:
            return []
        return _parse_duckduckgo_html(res.text, max_results=max_results)
    except Exception:
        return []


def _search_wikipedia(query: str, max_results: int = 3, timeout: float = 3.0) -> List[Dict[str, str]]:
    try:
        res = requests.get(
            "https://en.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": query[:220],
                "format": "json",
                "srlimit": max_results,
            },
            headers={"User-Agent": "EngiBot/1.0"},
            timeout=timeout,
        )
        if res.status_code != 200:
            return []
        hits = res.json().get("query", {}).get("search", []) or []
        results: List[Dict[str, str]] = []
        for hit in hits[:max_results]:
            title = _strip_html(hit.get("title", ""))[:180]
            snippet = _strip_html(hit.get("snippet", ""))[:420]
            if not title:
                continue
            slug = urllib.parse.quote(title.replace(" ", "_"))
            results.append({
                "title": title,
                "url": f"https://en.wikipedia.org/wiki/{slug}",
                "snippet": snippet,
                "source": "wikipedia",
            })
        return results
    except Exception:
        return []


def fetch_live_web_context(query: str, max_results: int = 4, timeout: float = 3.5) -> List[Dict[str, str]]:
    """Fetch fresh web search snippets with Wikipedia fallback; fails open to [] on offline errors."""
    if os.getenv("ENABLE_LIVE_WEB_GROUNDING", "1").strip().lower() in ("0", "false", "no", "off"):
        return []
    clean_q = (query or "").strip()
    if not clean_q:
        return []
    results = _search_duckduckgo(clean_q, max_results=max_results, timeout=timeout)
    if not results:
        results = _search_wikipedia(clean_q, max_results=min(3, max_results), timeout=min(3.0, timeout))
    return results


def build_live_grounding_block(query: str, results: Optional[List[Dict[str, str]]] = None) -> str:
    """Build a compact prompt grounding block from live search hits when available."""
    items = results if results is not None else fetch_live_web_context(query)
    if not items:
        return ""

    today_str = get_current_date_str()
    lines = [
        f"[LIVE WEB & UPDATED DATA GROUNDING — Retrieved {today_str}]",
        "Use the verified live web results below as authoritative over older pre-training cutoffs:",
    ]
    for idx, item in enumerate(items, 1):
        title = item.get("title", "").strip()
        url = item.get("url", "").strip()
        snippet = item.get("snippet", "").strip()
        line = f"{idx}. **{title}**"
        if url:
            line += f" ({url})"
        if snippet:
            line += f": {snippet}"
        lines.append(line)
    return "\n".join(lines)
