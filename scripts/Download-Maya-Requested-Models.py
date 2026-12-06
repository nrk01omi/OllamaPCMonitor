from pathlib import Path
from huggingface_hub import hf_hub_download
from huggingface_hub.errors import GatedRepoError

JOBS = [
    {
        "label": "OrcaRouter Qwen3.8 Flash Next Uncensored IQ3 XXS",
        "repo": "orcarouter/Qwen3.8-Flash-Next-Uncensored-GGUF",
        "revision": "98eb3357afd966c25cadd082c7f830eafde7aa52",
        "folder": Path(r"D:\Strata-data\models\Qwen3.8-Flash-Next-Uncensored-IQ3_XXS"),
        "files": [
            "Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00001-of-00002.gguf",
            "Qwen3.8-Flash-Next-Uncensored-IQ3_XXS-00002-of-00002.gguf",
        ],
    },
    {
        "label": "MiniMax M3.1 Flash Maya XS",
        "repo": "peasantsmith/MiniMax-M3.1-Flash-Maya-GGUF",
        "revision": "9d256f59f1abe27216511c82e3a8bbe4bd0930d0",
        "folder": Path(r"D:\Maya-data\models"),
        "files": [
            "Maya-XS/MiniMax-M3.1-Flash-Maya-XS-IQ1_S-00001-of-00002.gguf",
            "Maya-XS/MiniMax-M3.1-Flash-Maya-XS-IQ1_S-00002-of-00002.gguf",
            "Maya-XS/MiniMax-M3.1-Flash-Maya-XS-maya-indexers.bin",
        ],
    },
    {
        "label": "MiniMax M3.1 vision and drafter companions",
        "repo": "Mia-AiLab/MiniMax-M3.1-Flash-EXL3-EAQ-v1-3.5-bpw",
        "revision": "fe796c40546d8b28340c5ed85b892e181ee21dec",
        "folder": Path(r"D:\Maya-data\models\MiniMax-M3.1-Flash-companions"),
        "files": ["vision/model-vision-00001-of-00001.safetensors", "vision/config.json", "vision/preprocessor_config.json",
                  "dspark/model-dspark-00001.safetensors", "dspark/model.safetensors.index.json", "dspark/config.json",
                  "dspark/chat_template.jinja", "dspark/added_tokens.json", "dspark/merges.txt", "dspark/special_tokens_map.json",
                  "dspark/tokenizer.json", "dspark/tokenizer_config.json", "dspark/vocab.json"],
    },
    {
        "label": "Inkling 2 Small IQ1 S mix (smallest official quant)",
        "repo": "peasantsmith/Inkling-2-Small-GGUF",
        "revision": "a2df5495e1f01de834aef1d4f8807dac830a0776",
        "folder": Path(r"D:\Maya-data\models\Inkling-2-Small-IQ1_S-mix"),
        "files": [
            "Inkling-2-Small-IQ1_S-mix-00001-of-00003.gguf",
            "Inkling-2-Small-IQ1_S-mix-00002-of-00003.gguf",
            "Inkling-2-Small-IQ1_S-mix-00003-of-00003.gguf",
        ],
    },
    {
        "label": "Inkling 2 Small drafter and vision files",
        "repo": "peasantsmith/Inkling-2-Small-GGUF",
        "revision": "929dc580eef5d7bbf32c53bcbce1c2280813f3c7",
        "folder": Path(r"D:\Maya-data\models\Inkling-2-Small-companions"),
        "files": ["Inkling-2-Small-MTP-BF16.gguf", "mmproj-Inkling-2-Small-F16.gguf"],
    },
]

for job in JOBS:
    print(f"START {job['label']}", flush=True)
    job["folder"].mkdir(parents=True, exist_ok=True)
    try:
        for filename in job["files"]:
            path = hf_hub_download(
                repo_id=job["repo"], filename=filename, revision=job["revision"],
                local_dir=job["folder"], resume_download=True,
            )
            print(f"OK {filename} {Path(path).stat().st_size}", flush=True)
        print(f"DONE {job['label']}", flush=True)
    except GatedRepoError as exc:
        print(f"GATED {job['label']}: {exc}", flush=True)
    except Exception as exc:
        print(f"FAILED {job['label']}: {type(exc).__name__}: {exc}", flush=True)
