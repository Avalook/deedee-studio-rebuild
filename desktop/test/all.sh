#!/bin/bash
# Every test round of the app, side by side. Exit code 1 when anything fails.
#   DD_TEST_SEED=/path/to/content.git [DD_TEST_APP="/path/DeeDee Studio.app"] bash test/all.sh <folder for logs>
set -u
cd "$(dirname "$0")/.."
logs=${1:?folder for logs}
mkdir -p "$logs"
[ -n "${DD_TEST_APP:-}" ] && export DD_TEST_BUILD="$DD_TEST_APP/Contents/Resources/parts"
run() { # name, file, pattern
  node --test --test-name-pattern="$3" "test/$2.test.mjs" >"$logs/$1.log" 2>&1
  echo $? >"$logs/$1.code"
}
# Four at a time: each one is a database, an admin and a site builder.
run lam-viec work . &
run cua-so window . &
run nguoi-dung person . &
run ma-kich-hoat access . &
wait
run mang break 'mất mạng|cất được|mã kích' &
run tat-ngang break 'lúc đăng' &
run tat-khi-nap break 'lúc nạp' &
run hai-may break 'hai máy|kho cất|cổng bị|chỉ máy' &
wait
run dut-day-dia hard 'mạng đứt|ổ đĩa đầy|tệp quá' &
run lau-dai hard 'sửa rồi' &
run tai-dau safety 'lần tải đầu|bí mật' &
run doi-ma code . &
wait
run anh-iphone photo . &
run chuong bell . &
run keo-tha studio . &
wait
run anh-do-dang safety 'ảnh cùng tên' &
run sua-khi-lay safety 'sửa bài đúng lúc' &
run dang-khi-lay safety 'bấm đăng' &
run lay-hong safety 'lấy nội dung hỏng|sổ ghi|kho dữ liệu chết' &
wait
bad=0
for name in lam-viec cua-so nguoi-dung ma-kich-hoat mang tat-ngang tat-khi-nap hai-may dut-day-dia lau-dai tai-dau doi-ma anh-iphone chuong keo-tha anh-do-dang sua-khi-lay dang-khi-lay lay-hong; do
  code=$(cat "$logs/$name.code")
  echo "$name: thoát $code, đạt $(grep -c '^✔' "$logs/$name.log"), hỏng $(sed '/failing tests/,$d' "$logs/$name.log" | grep -c '^✖')"
  [ "$code" = 0 ] || { bad=1; sed -n '/failing tests/,$p' "$logs/$name.log" | head -40; }
done
exit $bad
