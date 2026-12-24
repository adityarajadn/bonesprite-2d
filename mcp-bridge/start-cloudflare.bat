@echo off
title BoneSprite 2D - Cloudflare MCP Bridge
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installing MCP bridge dependencies...
  call npm install
)
node start-cloudflare.mjs
pause
