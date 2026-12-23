#!/bin/bash
# usage: w10v1-vlm.sh <image> <prompt-out-name> <prompt>
z-ai vision -p "$3" -i "$1" -o "/home/z/my-project/agent-ctx/tmp/$2.json" >/dev/null 2>&1
python3 -c "import json; d=json.load(open('/home/z/my-project/agent-ctx/tmp/$2.json')); print(d['choices'][0]['message']['content'])"
