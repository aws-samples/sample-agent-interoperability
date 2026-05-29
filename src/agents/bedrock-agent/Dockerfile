FROM python:3.12-slim

WORKDIR /app

# Install dependencies first for layer caching
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy agent code, config, and shared modules
COPY agent.py .
COPY agent_card.json .
COPY shared/ shared/

EXPOSE 9000

RUN adduser --disabled-password --no-create-home appuser
USER appuser

CMD ["python", "agent.py"]
