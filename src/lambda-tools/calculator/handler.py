"""Calculator tool Lambda handler for AgentCore Gateway."""


def lambda_handler(event, context):
    """Handle calculator tool invocations from AgentCore Gateway.

    Tool name is passed via context.client_context.custom['bedrockAgentCoreToolName'].
    Tool arguments are passed directly in the event dict.
    """
    tool_name = "calculate"
    if hasattr(context, "client_context") and context.client_context:
        raw_name = context.client_context.custom.get("bedrockAgentCoreToolName", "")
        if "___" in raw_name:
            tool_name = raw_name.split("___", 1)[1]

    if tool_name == "calculate":
        expression = event.get("expression", "")
        allowed = set("0123456789+-*/.() ")
        if not expression or not all(c in allowed for c in expression):
            result = f"Error: invalid expression '{expression}'"
        else:
            try:
                value = eval(expression, {"__builtins__": {}})  # noqa: S307 - restricted charset + no builtins
                result = f"{expression} = {value}"
            except Exception as e:
                result = f"Error evaluating '{expression}': {e}"
    else:
        result = f"Unknown tool: {tool_name}"

    return {
        "content": [
            {"type": "text", "text": result}
        ]
    }
