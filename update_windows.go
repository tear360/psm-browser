//go:build windows

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

// launchUpdateHelper writes a small command script that waits for this
// process to quit, runs the installer silently, then starts the app again.
func launchUpdateHelper(installer string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if exe, err = filepath.Abs(exe); err != nil {
		return err
	}
	script := filepath.Join(filepath.Dir(installer), "apply-update.cmd")
	content := "@echo off\r\n" +
		"ping -n 3 127.0.0.1 >nul\r\n" +
		fmt.Sprintf("\"%s\" /S\r\n", installer) +
		"ping -n 2 127.0.0.1 >nul\r\n" +
		fmt.Sprintf("start \"\" \"%s\"\r\n", exe) +
		"(goto) 2>nul & del \"%~f0\"\r\n"
	if err := os.WriteFile(script, []byte(content), 0o644); err != nil {
		return err
	}
	cmd := exec.Command("cmd.exe", "/C", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	if err := cmd.Start(); err != nil {
		return err
	}
	_ = cmd.Process.Release()
	return nil
}
