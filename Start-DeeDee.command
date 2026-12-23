#!/bin/bash
if "$(dirname "$0")/deploy/mac.sh" start; then msg="Nhấn Enter để đóng cửa sổ (web vẫn chạy)."; else msg="KHỞI ĐỘNG LỖI, xem dòng phía trên. Nhấn Enter để đóng."; fi
echo
read -r -p "$msg"
