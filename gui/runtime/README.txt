Place a platform-appropriate openFPGALoader executable here before packaging to bundle it.
On Windows, copy dependent DLLs beside it as well. npm run sync:runtime can do this automatically
when OPENFPGALOADER_EXECUTABLE points to a local executable. If no executable is found, the script
attempts to build one from the repository; set OPENFPGALOADER_BUILD=0 to disable that fallback.
