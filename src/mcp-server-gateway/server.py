"""MCP Server A: Text analysis tools, deployed on AgentCore Runtime.

Registered as a Gateway target — agents discover these tools
through the Gateway MCP endpoint alongside Lambda/OpenAPI tools.
"""

import json
import logging
from mcp.server.fastmcp import FastMCP

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

mcp = FastMCP(
    "text-analysis-server",
    host="0.0.0.0",
    port=8000,
    stateless_http=True,
)


@mcp.tool()
def word_count(text: str) -> str:
    """Count the number of words, characters, and sentences in a text.

    Args:
        text: The text to analyze.

    Returns:
        A JSON string with word, character, and sentence counts.
    """
    words = len(text.split())
    chars = len(text)
    sentences = text.count(".") + text.count("!") + text.count("?")
    result = {"words": words, "characters": chars, "sentences": max(sentences, 1)}
    return json.dumps(result)


@mcp.tool()
def summarize_text(text: str, max_words: int = 50) -> str:
    """Create a simple extractive summary by taking the first N words.

    Args:
        text: The text to summarize.
        max_words: Maximum number of words in the summary.

    Returns:
        The summarized text.
    """
    words = text.split()
    if len(words) <= max_words:
        return text
    return " ".join(words[:max_words]) + "..."


@mcp.tool()
def find_keywords(text: str, top_n: int = 5) -> str:
    """Extract the most frequent meaningful words from a text.

    Args:
        text: The text to analyze.
        top_n: Number of top keywords to return.

    Returns:
        A JSON list of keywords with their frequencies.
    """
    stop_words = {
        "the", "a", "an", "is", "are", "was", "were", "be", "been",
        "being", "have", "has", "had", "do", "does", "did", "will",
        "would", "could", "should", "may", "might", "shall", "can",
        "to", "of", "in", "for", "on", "with", "at", "by", "from",
        "as", "into", "through", "during", "before", "after", "and",
        "but", "or", "nor", "not", "so", "yet", "both", "either",
        "neither", "each", "every", "all", "any", "few", "more",
        "most", "other", "some", "such", "no", "only", "own", "same",
        "than", "too", "very", "just", "because", "about", "this",
        "that", "it", "its", "i", "you", "he", "she", "we", "they",
    }
    words = text.lower().split()
    words = [w.strip(".,!?;:\"'()[]{}") for w in words if len(w) > 2]
    words = [w for w in words if w not in stop_words]

    freq: dict[str, int] = {}
    for w in words:
        freq[w] = freq.get(w, 0) + 1

    top = sorted(freq.items(), key=lambda x: x[1], reverse=True)[:top_n]
    return json.dumps([{"word": w, "count": c} for w, c in top])


@mcp.custom_route("/ping", methods=["GET"])
async def ping(request):
    from starlette.responses import JSONResponse
    return JSONResponse({"status": "healthy"})


if __name__ == "__main__":
    logger.info("Starting MCP Server A (text-analysis) on port 8000")
    mcp.run(transport="streamable-http")
