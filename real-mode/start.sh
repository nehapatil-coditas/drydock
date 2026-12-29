#!/bin/bash
# Prepares the workshop in the empty home directory, then hands over to an interactive shell.
cd /home/learner || exit 1
/opt/drydock/seed.sh "$1" >/dev/null 2>&1
cat > .bashrc <<'RC'
PS1='\[\e[1;33m\]real\[\e[0m\]:\[\e[1;36m\]\w\[\e[0m\]\$ '
alias ls='ls --color=auto'
alias ll='ls -la'
RC
[ -f .work ] && . ./.work
exec bash --rcfile .bashrc -i
