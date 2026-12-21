#!/usr/bin/env bash
# Run on your VPS (as a sudo-capable user). Creates the restricted pcagent
# tunnel user. Pass the PC tunnel public key as $1.
set -euo pipefail
PUBKEY="${1:?usage: setup-server.sh '<pc tunnel public key>'}"
sudo useradd -m -s /usr/sbin/nologin pcagent 2>/dev/null || true
sudo mkdir -p /home/pcagent/.ssh
echo "restrict,port-forwarding,permitlisten=\"127.0.0.1:18766\" $PUBKEY" | sudo tee /home/pcagent/.ssh/authorized_keys >/dev/null
sudo chown -R pcagent:pcagent /home/pcagent/.ssh
sudo chmod 700 /home/pcagent/.ssh
sudo chmod 600 /home/pcagent/.ssh/authorized_keys
mkdir -p ~/.config/miaopcagent ~/.local/bin
chmod 700 ~/.config/miaopcagent
echo "pcagent tunnel user ready. Next: install miaopc-call.py to ~/.local/bin"
echo "and place the shared token at ~/.config/miaopcagent/token (chmod 600)."
