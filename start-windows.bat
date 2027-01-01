@echo off
cd /d "%~dp0"
where py >nul 2>nul && (py -3 serve.py & goto done)
where python >nul 2>nul && (python serve.py & goto done)
echo Python is not installed. Get it from https://www.python.org/downloads/ and run this again.
:done
pause
