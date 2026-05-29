"""Weather tool Lambda handler for AgentCore Gateway."""

import json


WEATHER_DATA = {
    "paris": {"temp": "22°C", "condition": "partly cloudy", "humidity": "65%"},
    "london": {"temp": "15°C", "condition": "rainy", "humidity": "80%"},
    "new york": {"temp": "28°C", "condition": "sunny", "humidity": "45%"},
    "tokyo": {"temp": "26°C", "condition": "clear skies", "humidity": "55%"},
    "toulouse": {"temp": "24°C", "condition": "sunny", "humidity": "50%"},
    "hamburg": {"temp": "12°C", "condition": "overcast", "humidity": "75%"},
}


def lambda_handler(event, context):
    """Handle weather tool invocations from AgentCore Gateway.

    Tool name is passed via context.client_context.custom['bedrockAgentCoreToolName'].
    Tool arguments are passed directly in the event dict.
    """
    # Parse tool name (format: {target_name}___{tool_name})
    tool_name = "get_weather"
    if hasattr(context, "client_context") and context.client_context:
        raw_name = context.client_context.custom.get("bedrockAgentCoreToolName", "")
        if "___" in raw_name:
            tool_name = raw_name.split("___", 1)[1]

    if tool_name == "get_weather":
        city = event.get("city", "unknown")
        data = WEATHER_DATA.get(city.lower(), {
            "temp": "18°C",
            "condition": "mild",
            "humidity": "60%",
        })
        result = f"Weather in {city}: {data['temp']}, {data['condition']}, humidity {data['humidity']}"
    else:
        result = f"Unknown tool: {tool_name}"

    return {
        "content": [
            {"type": "text", "text": result}
        ]
    }
