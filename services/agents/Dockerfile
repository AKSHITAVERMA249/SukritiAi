FROM python:3.12-slim

WORKDIR /app
COPY pyproject.toml ./
COPY src ./src
COPY prompts ./prompts

RUN pip install --no-cache-dir .

ENV AGENTS_HOST=0.0.0.0
ENV AGENTS_PORT=8000
EXPOSE 8000

CMD ["uvicorn", "smriti_agents.main:app", "--host", "0.0.0.0", "--port", "8000"]
