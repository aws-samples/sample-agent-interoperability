"""MCP Server B: Unit conversion tools, deployed on AgentCore Runtime.

Consumed directly by agents via McpToolset (no Gateway in path).
Also consumable from Gemini Enterprise later.
"""

import json
import logging
from mcp.server.fastmcp import FastMCP

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

mcp = FastMCP(
    "unit-conversion-server",
    host="0.0.0.0",
    port=8000,
    stateless_http=True,
)


@mcp.tool()
def convert_temperature(value: float, from_unit: str, to_unit: str) -> str:
    """Convert temperature between Celsius, Fahrenheit, and Kelvin.

    Args:
        value: The temperature value to convert.
        from_unit: Source unit (celsius, fahrenheit, kelvin).
        to_unit: Target unit (celsius, fahrenheit, kelvin).

    Returns:
        The converted temperature with units.
    """
    from_unit = from_unit.lower().strip()
    to_unit = to_unit.lower().strip()

    if from_unit in ("fahrenheit", "f"):
        celsius = (value - 32) * 5 / 9
    elif from_unit in ("kelvin", "k"):
        celsius = value - 273.15
    else:
        celsius = value

    if to_unit in ("fahrenheit", "f"):
        result = celsius * 9 / 5 + 32
        unit_label = "°F"
    elif to_unit in ("kelvin", "k"):
        result = celsius + 273.15
        unit_label = "K"
    else:
        result = celsius
        unit_label = "°C"

    return f"{value} {from_unit} = {result:.2f}{unit_label}"


@mcp.tool()
def convert_distance(value: float, from_unit: str, to_unit: str) -> str:
    """Convert distance between km, miles, meters, feet, and nautical miles.

    Args:
        value: The distance value to convert.
        from_unit: Source unit (km, miles, meters, feet, nautical_miles).
        to_unit: Target unit (km, miles, meters, feet, nautical_miles).

    Returns:
        The converted distance with units.
    """
    to_meters = {
        "km": 1000, "kilometers": 1000,
        "miles": 1609.344, "mi": 1609.344,
        "meters": 1, "m": 1,
        "feet": 0.3048, "ft": 0.3048,
        "nautical_miles": 1852, "nm": 1852, "nmi": 1852,
    }

    from_factor = to_meters.get(from_unit.lower().strip(), 1)
    to_factor = to_meters.get(to_unit.lower().strip(), 1)

    meters = value * from_factor
    result = meters / to_factor

    return f"{value} {from_unit} = {result:.4f} {to_unit}"


@mcp.tool()
def convert_weight(value: float, from_unit: str, to_unit: str) -> str:
    """Convert weight between kg, pounds, ounces, and tons.

    Args:
        value: The weight value to convert.
        from_unit: Source unit (kg, pounds, ounces, tons, metric_tons).
        to_unit: Target unit (kg, pounds, ounces, tons, metric_tons).

    Returns:
        The converted weight with units.
    """
    to_kg = {
        "kg": 1, "kilograms": 1,
        "pounds": 0.453592, "lbs": 0.453592, "lb": 0.453592,
        "ounces": 0.0283495, "oz": 0.0283495,
        "tons": 907.185, "short_tons": 907.185,
        "metric_tons": 1000, "tonnes": 1000,
    }

    from_factor = to_kg.get(from_unit.lower().strip(), 1)
    to_factor = to_kg.get(to_unit.lower().strip(), 1)

    kg = value * from_factor
    result = kg / to_factor

    return f"{value} {from_unit} = {result:.4f} {to_unit}"


@mcp.custom_route("/ping", methods=["GET"])
async def ping(request):
    from starlette.responses import JSONResponse
    return JSONResponse({"status": "healthy"})


if __name__ == "__main__":
    logger.info("Starting MCP Server B (unit-conversion) on port 8000")
    mcp.run(transport="streamable-http")
