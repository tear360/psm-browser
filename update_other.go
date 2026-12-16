//go:build !windows

package main

import "errors"

// launchUpdateHelper exists only on Windows, where releases ship a setup file.
func launchUpdateHelper(string) error {
	return errors.New("mise à jour automatique disponible sur Windows uniquement")
}
