//go:build linux || darwin

package main

import (
	"errors"
	"golang.org/x/sys/unix"
	"os"
)

// Closing f (including on process exit) releases the lock. Never unlink the
// sidecar: a second writer could otherwise lock a different inode.
func tryLock(f *os.File) error {
	err := unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB)
	if errors.Is(err, unix.EWOULDBLOCK) {
		return errBusy
	}
	return err
}
