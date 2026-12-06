#!/bin/bash
cd "$(dirname "$0")" || exit 1
npm run denetle -- --ortam canli
echo
read -n 1 -s -r -p "Kapatmak için bir tuşa basın..."
echo
