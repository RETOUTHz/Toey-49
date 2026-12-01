#!/bin/bash
# FaceClass - Start Local Server
# วิธีใช้: เปิด Terminal แล้วรัน ./start.sh

PORT=3456
DIR="$(cd "$(dirname "$0")" && pwd)"

echo "🎓 FaceClass - ระบบเช็คชื่อด้วยใบหน้า"
echo "========================================"
echo ""

# Try different server options
if command -v python3 &>/dev/null; then
    echo "✅ ใช้ Python 3 server"
    echo "🌐 เปิดเบราว์เซอร์ที่: http://localhost:$PORT"
    echo ""
    echo "กด Ctrl+C เพื่อหยุด server"
    open "http://localhost:$PORT" 2>/dev/null
    cd "$DIR" && python3 -m http.server $PORT

elif command -v python &>/dev/null; then
    echo "✅ ใช้ Python 2 server"
    echo "🌐 เปิดเบราว์เซอร์ที่: http://localhost:$PORT"
    open "http://localhost:$PORT" 2>/dev/null
    cd "$DIR" && python -m SimpleHTTPServer $PORT

elif command -v npx &>/dev/null; then
    echo "✅ ใช้ Node.js serve"
    echo "🌐 เปิดเบราว์เซอร์ที่: http://localhost:$PORT"
    cd "$DIR" && npx serve . -p $PORT

elif command -v php &>/dev/null; then
    echo "✅ ใช้ PHP server"
    echo "🌐 เปิดเบราว์เซอร์ที่: http://localhost:$PORT"
    open "http://localhost:$PORT" 2>/dev/null
    cd "$DIR" && php -S localhost:$PORT

elif command -v ruby &>/dev/null; then
    echo "✅ ใช้ Ruby server"
    echo "🌐 เปิดเบราว์เซอร์ที่: http://localhost:$PORT"
    open "http://localhost:$PORT" 2>/dev/null
    cd "$DIR" && ruby -run -e httpd . -p $PORT

else
    echo "❌ ไม่พบ runtime ที่รองรับ"
    echo ""
    echo "วิธีแก้ไข:"
    echo "1. ติดตั้ง Node.js จาก https://nodejs.org"
    echo "   แล้วรัน: npx serve . -p 3456"
    echo ""
    echo "2. หรือใช้ VS Code + Live Server extension"
    echo "   แล้วคลิกขวาที่ index.html > Open with Live Server"
    exit 1
fi
