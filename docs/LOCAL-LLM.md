# Local models

Private AI Config Manager uses the OpenAI-compatible Chat Completions API for conflict proposals and consistency analysis. Run the model server where the VS Code workspace extension runs. In WSL, an SSH window, or a dev container, `127.0.0.1` refers to that environment. The extension appends `/chat/completions` to the configured base URL.

## Ollama

Open the Ollama app or run `ollama serve` for a CLI installation. Ollama binds to `127.0.0.1:11434` by default. For a local-only server, set `OLLAMA_NO_CLOUD=1` in the server environment and restart Ollama. [Ollama CLI](https://docs.ollama.com/cli), [Ollama local FAQ](https://docs.ollama.com/faq)

Use `ollama ls` to find the exact model name, including its tag. Set these values in VS Code User Settings on the workspace host.

```json
{
  "privateAiConfig.ai.enabled": true,
  "privateAiConfig.ai.baseUrl": "http://127.0.0.1:11434/v1",
  "privateAiConfig.ai.model": "pacm-local:latest",
  "privateAiConfig.ai.maxContextTokens": 2048
}
```

Replace `pacm-local:latest` with an installed model ID. A standard local Ollama server works with an empty API key. Verify the model ID with `curl http://127.0.0.1:11434/v1/models`. On Windows PowerShell, use `curl.exe`. [Ollama OpenAI compatibility](https://docs.ollama.com/api/openai-compatibility)

Set the server context length in the Ollama app or set `OLLAMA_CONTEXT_LENGTH=8192` in the server environment before startup. For a model-specific context, save a `Modelfile` containing the following, replace the `FROM` value with the installed base model, and run `ollama create pacm-local -f Modelfile`. Set the extension's model ID to the resulting name. Confirm the allocated context with `ollama ps` after a request loads the model. [Ollama context length](https://docs.ollama.com/context-length), [Ollama OpenAI context setup](https://docs.ollama.com/api/openai-compatibility#setting-the-local-context-size)

```text
FROM your-installed-chat-model
PARAMETER num_ctx 8192
```

## vLLM

On Windows, run vLLM in WSL and open the project in a VS Code WSL window to use the same loopback address. [vLLM platform requirements](https://docs.vllm.ai/en/latest/getting_started/installation/gpu/#requirements)

Serve a locally available text-generation model with a chat template. Replace the path with the installed model directory. Choose a context length supported by the model and available memory. [vLLM online serving](https://docs.vllm.ai/en/latest/serving/online_serving/), [vLLM serve arguments](https://docs.vllm.ai/en/latest/cli/serve/)

```sh
vllm serve "/path/to/installed/chat-model" --host 127.0.0.1 --port 8000 --served-model-name pacm-local --max-model-len 8192
```

Enable AI, set `privateAiConfig.ai.baseUrl` to `http://127.0.0.1:8000/v1`, and set `privateAiConfig.ai.model` to `pacm-local` to match `--served-model-name`. Confirm the reported ID with `curl http://127.0.0.1:8000/v1/models`. If the model lacks a chat template, supply its compatible template with `--chat-template`. [vLLM online serving](https://docs.vllm.ai/en/latest/serving/online_serving/), [vLLM serve arguments](https://docs.vllm.ai/en/latest/cli/serve/)

## Context, authentication, and first use

- `privateAiConfig.ai.maxContextTokens` controls the extension's consistency analysis budget and the optional project context for conflict proposals. Start at `2048` for an `8192`-token model context. Leave room for the chat template and generated answer. Review the server's model context separately if requests report a context limit.
- For an endpoint that requires a key, run **Private AI Config: Set Api Key** to store it in VS Code Secret Storage. Run the same command with an empty value to clear the saved key. Use the base URL field for the endpoint address only.
- The extension asks for consent before sending file contents to a non-loopback endpoint. The confirmation names the host and applies to that configured base URL.
- Run **Private AI Config: Analyze Consistency** on a linked workspace with managed text files, or use **Ask AI** on a supported text conflict. Check that the model returns a valid response. Review a proposal's diff before accepting it.
