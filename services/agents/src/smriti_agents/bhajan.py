"""Public-domain bhajan lookup for Saathi."""

from __future__ import annotations

import re
from urllib.parse import quote

import httpx

_REQUEST_RE = re.compile(
    r"(?:bhajan|भजन|आरती|aarti|चालीसा|chalisa|स्तोत्र|stotra)\s*"
    r"(?:sunao|sunaao|suna do|पढ़ो|पढ़ो|सुनाओ|सुना दो)?\s*",
    re.IGNORECASE,
)


def bhajan_search_term(text: str) -> str | None:
    if not re.search(
        r"bhajan|भजन|आरती|aarti|चालीसा|chalisa|स्तोत्र|stotra", text, re.IGNORECASE
    ):
        return None
    term = _REQUEST_RE.sub(" ", text)
    term = re.sub(
        r"\b(?:please|beta|sukriti|mujhe|koi|ek|sunao|sunaao|suna do|dhun|lay)\b",
        " ", term, flags=re.I,
    )
    term = re.sub(r"[.,!?।]+", " ", term).strip()
    return term[:120] or "भजन"


async def search_public_bhajan(text: str) -> tuple[str, str] | None:
    """Return a short Wikisource text and its source URL; no general web-page scraping."""
    term = bhajan_search_term(text)
    if not term:
        return None
    api = "https://hi.wikisource.org/w/api.php"
    headers = {"User-Agent": "SukritiAI/1.0 (elder-care voice assistant)"}
    try:
        async with httpx.AsyncClient(timeout=5.0, follow_redirects=True, headers=headers) as client:
            search = await client.get(api, params={
                "action": "query", "list": "search", "srsearch": term,
                "srnamespace": 0, "srlimit": 3, "format": "json",
            })
            search.raise_for_status()
            hits = search.json().get("query", {}).get("search", [])
            if not hits:
                return None
            title = str(hits[0].get("title", ""))
            pages = await client.get(api, params={
                "action": "query", "prop": "extracts", "explaintext": 1,
                "exchars": 1400, "titles": title, "format": "json",
            })
            pages.raise_for_status()
            records = pages.json().get("query", {}).get("pages", {})
            page: dict[str, object] = next(iter(records.values()), {})
            extract = re.sub(r"\n{3,}", "\n\n", str(page.get("extract", ""))).strip()
            if not extract or len(extract) < 40:
                return None
            url = "https://hi.wikisource.org/wiki/" + quote(title.replace(" ", "_"))
            return extract[:1400], url
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return None
