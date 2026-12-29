# The only image Real Mode can start. It runs without network, capabilities or root.
FROM alpine:3.22
RUN apk add --no-cache bash coreutils findutils gawk git grep jq less nano procps-ng python3 sed shellcheck vim \
 && adduser -D -u 10001 -s /bin/bash learner
COPY start.sh check.sh seed.sh /opt/drydock/
RUN chmod 0555 /opt/drydock/*.sh
USER 10001:10001
WORKDIR /home/learner
CMD ["/opt/drydock/start.sh", "shell"]
