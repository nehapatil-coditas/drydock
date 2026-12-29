// Written by scripts/real-tools.mjs from the real tools. Do not edit.
export const DOCKER = {
 "all": "run exec ps build bake pull push images login logout search version info agent ai builder buildx compose container context debug desktop dhi extension image init manifest mcp model network offload pass plugin scout system volume swarm attach commit cp create diff events export history import inspect kill load logs pause port rename restart rm rmi save start stats stop tag top unpause update wait",
 "groups": {
  "network": "connect create disconnect inspect ls prune rm",
  "volume": "create inspect ls prune rm",
  "system": "df events info prune",
  "container": "attach commit cp create diff exec export inspect kill logs ls pause port prune rename restart rm run start stats stop top unpause update wait",
  "image": "build history import inspect load ls prune pull push rm save tag",
  "compose": "bridge attach build commit config cp create down events exec export images kill logs ls pause port ps publish pull push restart rm run scale start stats stop top unpause up version volumes wait watch"
 },
 "cmd": {
  "run": [
   "docker run [OPTIONS] IMAGE [COMMAND] [ARG...]",
   "P a= add-host= annotation= attach= blkio-weight-device= blkio-weight= c= cap-add= cap-drop= cgroup-parent= cgroupns= cidfile= cpu-period= cpu-quota= cpu-rt-period= cpu-rt-runtime= cpu-shares= cpus= cpuset-cpus= cpuset-mems= d detach detach-keys= device-cgroup-rule= device-read-bps= device-read-iops= device-write-bps= device-write-iops= device= dns-option= dns-search= dns= domainname= e= entrypoint= env-file= env= expose= gpus= group-add= h= health-cmd= health-interval= health-retries= health-start-interval= health-start-period= health-timeout= help hostname= i init interactive ip6= ip= ipc= isolation= l= label-file= label= link-local-ip= link= log-driver= log-opt= m= mac-address= memory-reservation= memory-swap= memory-swappiness= memory= mount= name= network-alias= network= no-healthcheck oom-kill-disable oom-score-adj= p= pid= pids-limit= platform= privileged publish-all publish= pull= q quiet read-only restart= rm runtime= security-opt= shm-size= sig-proxy stop-signal= stop-timeout= storage-opt= sysctl= t tmpfs= tty u= ulimit= umask= use-api-socket user= userns= uts= v= volume-driver= volume= volumes-from= w= workdir="
  ],
  "ps": [
   "docker ps [OPTIONS]",
   "a all f= filter= format= l last= latest n= no-trunc q quiet s size"
  ],
  "logs": [
   "docker logs [OPTIONS] CONTAINER",
   "details f follow n= since= t tail= timestamps until="
  ],
  "stop": [
   "docker stop [OPTIONS] CONTAINER [CONTAINER...]",
   "s= signal= t= timeout="
  ],
  "kill": [
   "docker kill [OPTIONS] CONTAINER [CONTAINER...]",
   "s= signal="
  ],
  "start": [
   "docker start [OPTIONS] CONTAINER [CONTAINER...]",
   "a attach detach-keys= i interactive"
  ],
  "restart": [
   "docker restart [OPTIONS] CONTAINER [CONTAINER...]",
   "s= signal= t= timeout="
  ],
  "rm": [
   "docker rm [OPTIONS] CONTAINER [CONTAINER...]",
   "f force l link v volumes"
  ],
  "rmi": [
   "docker rmi [OPTIONS] IMAGE [IMAGE...]",
   "f force no-prune platform="
  ],
  "exec": [
   "docker exec [OPTIONS] CONTAINER COMMAND [ARG...]",
   "d detach detach-keys= e= env-file= env= i interactive privileged t tty u= user= w= workdir="
  ],
  "inspect": [
   "docker inspect [OPTIONS] NAME|ID [NAME|ID...]",
   "f= format= s size type="
  ],
  "history": [
   "docker history [OPTIONS] IMAGE",
   "H format= human no-trunc platform= q quiet"
  ],
  "tag": [
   "docker tag SOURCE_IMAGE[:TAG] TARGET_IMAGE[:TAG]",
   ""
  ],
  "login": [
   "docker login [OPTIONS] [SERVER]",
   "p= password-stdin password= u= username="
  ],
  "push": [
   "docker push [OPTIONS] NAME[:TAG]",
   "a all-tags platform= q quiet"
  ],
  "pull": [
   "docker pull [OPTIONS] NAME[:TAG|@DIGEST]",
   "a all-tags platform= q quiet"
  ],
  "build": [
   "docker buildx build [OPTIONS] PATH | URL | -",
   "D add-host= allow= annotation= attest= build-arg= build-context= builder= cache-from= cache-to= call= cgroup-parent= check debug f= file= iidfile= label= load metadata-file= network= no-cache no-cache-filter= o= output= platform= policy= progress= provenance= pull push q quiet resource= sbom= secret= shm-size= ssh= t= tag= target= ulimit="
  ],
  "images": [
   "docker images [OPTIONS] [REPOSITORY[:TAG]]",
   "a all digests f= filter= format= no-trunc q quiet tree"
  ],
  "stats": [
   "docker stats [OPTIONS] [CONTAINER...]",
   "a all format= no-stream no-trunc"
  ],
  "top": [
   "docker top CONTAINER [ps OPTIONS]",
   ""
  ],
  "version": [
   "docker version [OPTIONS]",
   "f= format="
  ],
  "compose": [
   "docker compose [OPTIONS] COMMAND",
   "all-resources ansi= compatibility dry-run env-file= f= file= p= parallel= profile= progress= project-directory= project-name="
  ],
  "network ls": [
   "docker network ls [OPTIONS]",
   "f= filter= format= no-trunc q quiet"
  ],
  "network create": [
   "docker network create [OPTIONS] NETWORK",
   "attachable aux-address= config-from= config-only d= driver= gateway= ingress internal ip-range= ipam-driver= ipam-opt= ipv4 ipv6 label= o= opt= scope= subnet="
  ],
  "network inspect": [
   "docker network inspect [OPTIONS] NETWORK [NETWORK...]",
   "f= format= v verbose"
  ],
  "network connect": [
   "docker network connect [OPTIONS] NETWORK CONTAINER",
   "alias= driver-opt= gw-priority= ip6= ip= link-local-ip= link="
  ],
  "network disconnect": [
   "docker network disconnect [OPTIONS] NETWORK CONTAINER",
   "f force"
  ],
  "network rm": [
   "docker network rm NETWORK [NETWORK...]",
   "f force"
  ],
  "network prune": [
   "docker network prune [OPTIONS]",
   "f filter= force"
  ],
  "volume ls": [
   "docker volume ls [OPTIONS]",
   "f= filter= format= q quiet"
  ],
  "volume create": [
   "docker volume create [OPTIONS] [VOLUME]",
   "d= driver= label= o= opt="
  ],
  "volume inspect": [
   "docker volume inspect [OPTIONS] VOLUME [VOLUME...]",
   "f= format="
  ],
  "volume rm": [
   "docker volume rm [OPTIONS] VOLUME [VOLUME...]",
   "f force"
  ],
  "volume prune": [
   "docker volume prune [OPTIONS]",
   "a all f filter= force"
  ],
  "system df": [
   "docker system df [OPTIONS]",
   "format= v verbose"
  ],
  "system prune": [
   "docker system prune [OPTIONS]",
   "a all f filter= force volumes"
  ],
  "container ls": [
   "docker container ls [OPTIONS]",
   "a all f= filter= format= l last= latest n= no-trunc q quiet s size"
  ],
  "container prune": [
   "docker container prune [OPTIONS]",
   "f filter= force"
  ],
  "image ls": [
   "docker image ls [OPTIONS] [REPOSITORY[:TAG]]",
   "a all digests f= filter= format= no-trunc q quiet tree"
  ],
  "image rm": [
   "docker image rm [OPTIONS] IMAGE [IMAGE...]",
   "f force no-prune platform="
  ],
  "image prune": [
   "docker image prune [OPTIONS]",
   "a all f filter= force"
  ],
  "compose up": [
   "docker compose up [OPTIONS] [SERVICE...]",
   "V abort-on-container-exit abort-on-container-failure always-recreate-deps attach-dependencies attach= build d detach dry-run exit-code-from= force-recreate menu no-attach= no-build no-color no-deps no-log-prefix no-recreate no-start pull= quiet-build quiet-pull remove-orphans renew-anon-volumes scale= t= timeout= timestamps w wait wait-timeout= watch y yes"
  ],
  "compose down": [
   "docker compose down [OPTIONS] [SERVICES]",
   "dry-run remove-orphans rmi= t= timeout= v volumes"
  ],
  "compose ps": [
   "docker compose ps [OPTIONS] [SERVICE...]",
   "a all dry-run filter= format= no-trunc orphans q quiet services status="
  ],
  "compose logs": [
   "docker compose logs [OPTIONS] [SERVICE...]",
   "dry-run f follow index= n= no-color no-log-prefix since= t tail= timestamps until="
  ],
  "compose exec": [
   "docker compose exec [OPTIONS] SERVICE COMMAND [ARGS...]",
   "T d detach dry-run e= env= index= no-tty privileged u= user= w= workdir="
  ],
  "compose build": [
   "docker compose build [OPTIONS] [SERVICE...]",
   "build-arg= builder= check dry-run m= memory= no-cache print provenance= pull push q quiet sbom= ssh= with-dependencies"
  ],
  "compose restart": [
   "docker compose restart [OPTIONS] [SERVICE...]",
   "dry-run no-deps t= timeout="
  ],
  "compose config": [
   "docker compose config [OPTIONS] [SERVICE...]",
   "dry-run environment format= hash= images lock-image-digests models networks no-consistency no-env-resolution no-interpolate no-normalize no-path-resolution o= output= profiles q quiet resolve-image-digests services variables volumes"
  ]
 }
};
export const KUBECTL = {
 "all": "create expose run set explain get edit delete rollout scale autoscale certificate cluster-info top cordon uncordon drain taint describe logs attach exec port-forward proxy cp auth debug events diff apply patch replace wait kustomize label annotate completion api-resources api-versions config kuberc plugin version",
 "global": "as-group= as-uid= as-user-extra= as= cache-dir= certificate-authority= client-certificate= client-key= cluster= context= disable-compression insecure-skip-tls-verify kubeconfig= kuberc= log-flush-frequency= match-server-version n= namespace= password= profile-output= profile= request-timeout= s= server= tls-server-name= token= user= username= v= vmodule= warnings-as-errors",
 "groups": {
  "create": "clusterrole clusterrolebinding configmap cronjob deployment ingress job namespace poddisruptionbudget priorityclass quota role rolebinding secret service serviceaccount token",
  "rollout": "history pause restart resume status undo",
  "set": "env image resources selector serviceaccount subject",
  "config": "current-context delete-cluster delete-context delete-user get-clusters get-contexts get-users rename-context set set-cluster set-context set-credentials unset use-context view",
  "top": "node pod"
 },
 "cmd": {
  "get": "A L= R all-namespaces allow-missing-template-keys chunk-size= f= field-selector= filename= ignore-not-found k= kustomize= l= label-columns= no-headers o= output-watch-events output= raw= recursive selector= server-print show-kind show-labels show-managed-fields sort-by= subresource= template= w watch watch-only",
  "describe": "A R all-namespaces chunk-size= f= filename= k= kustomize= l= recursive selector= show-events",
  "logs": "all-containers all-pods c= container= f follow ignore-errors insecure-skip-tls-verify-backend l= limit-bytes= max-log-requests= p pod-running-timeout= prefix previous selector= since-time= since= tail= timestamps",
  "apply": "R all allow-missing-template-keys cascade? dry-run? f= field-manager= filename= force force-conflicts grace-period= k= kustomize= l= o= openapi-patch output= overwrite prune prune-allowlist= recursive selector= server-side show-managed-fields subresource= template= timeout= validate= wait",
  "create": "R allow-missing-template-keys dry-run? edit f= field-manager= filename= k= kustomize= l= o= output= raw= recursive save-config selector= show-managed-fields template= validate= windows-line-endings",
  "delete": "A R all all-namespaces cascade? dry-run? f= field-selector= filename= force grace-period= i ignore-not-found interactive k= kustomize= l= now o= output= raw= recursive selector= timeout= wait",
  "scale": "R all allow-missing-template-keys current-replicas= dry-run? f= filename= k= kustomize= l= o= output= recursive replicas= resource-version= selector= show-managed-fields template= timeout=",
  "rollout": "",
  "set": "",
  "expose": "R allow-missing-template-keys cluster-ip= dry-run? external-ip= f= field-manager= filename= k= kustomize= l= labels= load-balancer-ip= name= o= output= override-type= overrides= port= protocol= recursive save-config selector= session-affinity= show-managed-fields target-port= template= type=",
  "exec": "c= container= f= filename= i pod-running-timeout= q quiet stdin t tty",
  "run": "R allow-missing-template-keys annotations= attach cascade? command detach-keys= dry-run? env= expose f= field-manager= filename= force grace-period= i image-pull-policy= image= k= kustomize= l= labels= leave-stdin-open o= output= override-type= overrides= pod-running-timeout= port= privileged q quiet recursive restart= rm save-config show-managed-fields stdin t template= timeout= tty wait",
  "edit": "R allow-missing-template-keys f= field-manager= filename= k= kustomize= o= output-patch output= recursive save-config show-managed-fields subresource= template= validate= windows-line-endings",
  "patch": "R allow-missing-template-keys dry-run? f= field-manager= filename= k= kustomize= local o= output= p= patch-file= patch= recursive show-managed-fields subresource= template= type=",
  "label": "A R all all-namespaces allow-missing-template-keys dry-run? f= field-manager= field-selector= filename= k= kustomize= l= list local o= output= overwrite recursive resource-version= selector= show-managed-fields template=",
  "taint": "all allow-missing-template-keys dry-run? field-manager= l= o= output= overwrite selector= show-managed-fields template= validate=",
  "cordon": "dry-run? l= selector=",
  "uncordon": "dry-run? l= selector=",
  "drain": "chunk-size= delete-emptydir-data disable-eviction dry-run? force grace-period= ignore-daemonsets l= pod-selector= selector= skip-wait-for-delete-timeout= timeout=",
  "top": "",
  "port-forward": "address= pod-running-timeout=",
  "autoscale": "R allow-missing-template-keys cpu= dry-run? f= field-manager= filename= k= kustomize= max= memory= min= name= o= output= recursive save-config show-managed-fields template=",
  "config": "",
  "explain": "R api-version= o= output= recursive",
  "diff": "R concurrency= f= field-manager= filename= force-conflicts k= kustomize= l= prune prune-allowlist= recursive selector= server-side show-managed-fields show-secrets",
  "version": "client o= output=",
  "cluster-info": "",
  "api-resources": "api-group= cached categories= namespaced no-headers o= output= show-managed-fields sort-by= verbs=",
  "wait": "A R all all-namespaces allow-missing-template-keys f= field-selector= filename= for= l= local o= output= recursive selector= show-managed-fields template= timeout=",
  "create job": "allow-missing-template-keys dry-run? field-manager= from= image= o= output= save-config show-managed-fields template= validate=",
  "create cronjob": "allow-missing-template-keys dry-run? field-manager= image= o= output= restart= save-config schedule= show-managed-fields template= validate=",
  "create ingress": "allow-missing-template-keys annotation= class= default-backend= dry-run? field-manager= o= output= rule= save-config show-managed-fields template= validate=",
  "create service": "",
  "create service clusterip": "allow-missing-template-keys clusterip= dry-run? field-manager= o= output= save-config show-managed-fields tcp= template= validate=",
  "create service nodeport": "allow-missing-template-keys dry-run? field-manager= node-port= o= output= save-config show-managed-fields tcp= template= validate=",
  "create service loadbalancer": "allow-missing-template-keys dry-run? field-manager= o= output= save-config show-managed-fields tcp= template= validate=",
  "create service externalname": "allow-missing-template-keys dry-run? external-name= field-manager= o= output= save-config show-managed-fields tcp= template= validate=",
  "create deployment": "allow-missing-template-keys dry-run? field-manager= image= o= output= port= r= replicas= save-config show-managed-fields template= validate=",
  "create configmap": "allow-missing-template-keys append-hash dry-run? field-manager= from-env-file= from-file= from-literal= o= output= save-config show-managed-fields template= validate=",
  "create secret": "",
  "create secret generic": "allow-missing-template-keys append-hash dry-run? field-manager= from-env-file= from-file= from-literal= o= output= save-config show-managed-fields template= type= validate=",
  "create secret tls": "allow-missing-template-keys append-hash cert= dry-run? field-manager= key= o= output= save-config show-managed-fields template= validate=",
  "create secret docker-registry": "allow-missing-template-keys append-hash docker-email= docker-password= docker-server= docker-username= dry-run? field-manager= from-file= o= output= save-config show-managed-fields template= validate=",
  "create namespace": "allow-missing-template-keys dry-run? field-manager= o= output= save-config show-managed-fields template= validate=",
  "rollout status": "R f= filename= k= kustomize= l= recursive revision= selector= timeout= w watch",
  "rollout history": "R allow-missing-template-keys f= filename= k= kustomize= l= o= output= recursive revision= selector= show-managed-fields template=",
  "rollout undo": "R allow-missing-template-keys dry-run? f= filename= k= kustomize= l= o= output= recursive selector= show-managed-fields template= to-revision=",
  "rollout restart": "R allow-missing-template-keys f= field-manager= filename= k= kustomize= l= o= output= recursive selector= show-managed-fields template=",
  "rollout pause": "R allow-missing-template-keys f= field-manager= filename= k= kustomize= l= o= output= recursive selector= show-managed-fields template=",
  "rollout resume": "R allow-missing-template-keys f= field-manager= filename= k= kustomize= l= o= output= recursive selector= show-managed-fields template=",
  "set image": "R all allow-missing-template-keys dry-run? f= field-manager= filename= k= kustomize= l= local o= output= recursive selector= show-managed-fields template=",
  "set env": "R all allow-missing-template-keys c= containers= dry-run? e= env= f= field-manager= filename= from= k= keys= kustomize= l= list local o= output= overwrite prefix= recursive resolve selector= show-managed-fields template=",
  "set resources": "R all allow-missing-template-keys c= containers= dry-run? f= field-manager= filename= k= kustomize= l= limits= local o= output= recursive requests= selector= show-managed-fields template=",
  "config set-context": "cluster= current n= namespace= user=",
  "config current-context": "",
  "config view": "allow-missing-template-keys flatten merge minify o= output= raw show-managed-fields template=",
  "config use-context": "",
  "config get-contexts": "no-headers o= output=",
  "top pod": "A all-namespaces containers field-selector= l= no-headers selector= show-swap sort-by= sum use-protocol-buffers",
  "top node": "l= no-headers selector= show-capacity show-swap sort-by= use-protocol-buffers"
 }
};
export const GIT = {
 "all": "add am annotate apply archive backfill bisect blame branch bugreport bundle cat-file check-attr check-ignore check-mailmap check-ref-format checkout checkout-index cherry cherry-pick citool clean clone column commit commit-graph commit-tree config count-objects credential credential-cache credential-store credential-wincred daemon describe diagnose diff diff-files diff-index diff-pairs diff-tree difftool fast-export fast-import fetch fetch-pack filter-branch fmt-merge-msg for-each-ref for-each-repo format-patch fsck fsck-objects gc get-tar-commit-id grep gui hash-object help hook http-backend http-fetch http-push imap-send index-pack init init-db instaweb interpret-trailers last-modified log ls-files ls-remote ls-tree mailinfo mailsplit maintenance merge merge-base merge-file merge-index merge-octopus merge-one-file merge-ours merge-recursive merge-recursive-ours merge-recursive-theirs merge-resolve merge-subtree merge-tree mergetool mktag mktree multi-pack-index mv name-rev notes pack-objects pack-redundant pack-refs patch-id pickaxe prune prune-packed pull push quiltimport range-diff read-tree rebase receive-pack reflog refs remote remote-ext remote-fd remote-ftp remote-ftps remote-http remote-https repack replace replay repo request-pull rerere reset restore rev-list rev-parse revert rm send-email send-pack shortlog show show-branch show-index show-ref sparse-checkout stage stash status stripspace submodule subtree survey svn switch symbolic-ref tag unpack-file unpack-objects update update-index update-ref update-server-info upload-archive upload-pack var verify-commit verify-pack verify-tag version whatchanged worktree write-tree askpass askyesno credential-helper-selector credential-manager lfs update-git-for-windows",
 "common": "clone init add mv restore rm bisect diff grep log show status backfill branch commit merge rebase reset switch tag fetch pull push",
 "cmd": {
  "init": [
   "usage: git init [-q | --quiet] [--bare] [--template=<template-directory>]\n                [--separate-git-dir <git-dir>] [--object-format=<format>]\n                [--ref-format=<format>]\n                [-b <branch-name> | --initial-branch=<branch-name>]\n                [--shared[=<permissions>]] [<directory>]",
   "- b= bare initial-branch= no-bare no-initial-branch no-object-format no-quiet no-ref-format no-separate-git-dir no-template object-format= q quiet ref-format= separate-git-dir= shared template="
  ],
  "clone": [
   "usage: git clone [<options>] [--] <repo> [<dir>]",
   "- 4 6 also-filter-submodules b= bare branch= bundle-uri= c= checkout config= depth= dissociate filter= hardlinks ipv4 ipv6 j= jobs= l local mirror n naked no-also-filter-submodules no-bare no-branch no-bundle-uri no-checkout no-config no-depth no-dissociate no-filter no-hardlinks no-jobs no-local no-mirror no-naked no-origin no-progress no-quiet no-recurse-submodules no-recursive no-ref-format no-reference no-reference-if-able no-reject-shallow no-remote-submodules no-revision no-separate-git-dir no-server-option no-shallow-exclude no-shallow-since no-shallow-submodules no-shared no-single-branch no-sparse no-tags no-template no-upload-pack no-verbose o= origin= progress q quiet recurse-submodules recursive ref-format= reference-if-able= reference= reject-shallow remote-submodules revision= s separate-git-dir= server-option= shallow-exclude= shallow-since= shallow-submodules shared single-branch sparse tags template= u= upload-pack= v verbose"
  ],
  "status": [
   "usage: git status [<options>] [--] [<pathspec>...]",
   "- M? ahead-behind b branch column find-renames? ignore-submodules ignored long no-ahead-behind no-branch no-column no-ignore-submodules no-ignored no-long no-null no-porcelain no-renames no-short no-show-stash no-untracked-files no-verbose null porcelain renames s short show-stash u? untracked-files? v verbose z"
  ],
  "add": [
   "usage: git add [<options>] [--] <pathspec>...",
   "- A N U= all chmod= dry-run e edit f force i ignore-errors ignore-missing ignore-removal intent-to-add inter-hunk-context= interactive n no-all no-chmod no-dry-run no-edit no-force no-ignore-errors no-ignore-missing no-ignore-removal no-intent-to-add no-interactive no-patch no-pathspec-file-nul no-pathspec-from-file no-refresh no-renormalize no-sparse no-update no-verbose no-warn-embedded-repo p patch pathspec-file-nul pathspec-from-file= refresh renormalize sparse u unified= update v verbose warn-embedded-repo"
  ],
  "commit": [
   "usage: git commit [-a | --interactive | --patch] [-s] [-v] [-u[<mode>]] [--amend]\n                  [--dry-run] [(-c | -C | --squash) <commit> | --fixup [(amend|reword):]<commit>]\n                  [-F <file> | -m <msg>] [--reset-author] [--allow-empty]\n                  [--allow-empty-message] [--no-verify] [-e] [--author=<author>]\n                  [--date=<date>] [--cleanup=<mode>] [--[no-]status]\n                  [-i | -o] [--pathspec-from-file=<file> [--pathspec-file-nul]]\n                  [(--trailer <token>[(=|:)<value>])...] [-S[<keyid>]]\n                  [--] [<pathspec>...]",
   "- C= F= S? U= a ahead-behind all allow-empty allow-empty-message amend author= branch c= cleanup= date= dry-run e edit file= fixup= gpg-sign? i include inter-hunk-context= interactive long m= message= n no-ahead-behind no-all no-allow-empty no-allow-empty-message no-amend no-author no-branch no-cleanup no-date no-dry-run no-edit no-file no-fixup no-gpg-sign no-include no-interactive no-long no-message no-null no-only no-patch no-pathspec-file-nul no-pathspec-from-file no-porcelain no-post-rewrite no-quiet no-reedit-message no-reset-author no-reuse-message no-short no-signoff no-squash no-status no-template no-untracked-files no-verbose no-verify null o only p patch pathspec-file-nul pathspec-from-file= porcelain post-rewrite q quiet reedit-message= reset-author reuse-message= s short signoff squash= status t= template= trailer= u? unified= untracked-files? v verbose verify z"
  ],
  "log": [
   "usage: git log [<options>] [<revision-range>] [[--] <path>...]\n   or: git show [<options>] <object>...",
   "- B C D E F G= I= L= M O= P R S= U= W X a abbrev-commit abbrev? after= all all-match alternate-refs ancestry-path? anchored= author-date-order author= b basic-regexp before= binary bisect boundary branches? break-rewrites? c cc check cherry cherry-mark cherry-pick children clear-decorations color-moved-ws= color-moved? color-words? color? combined-all-paths committer= compact-summary cumulative date-order date= dd decorate decorate-refs-exclude= decorate-refs= default-prefix dense diff-algorithm= diff-filter= diff-merges= dirstat-by-file? dirstat? do-walk dst-prefix= encoding= exclude-first-parent-only exclude-hidden= exclude= expand-tabs= ext-diff extended-regexp find-copies-harder find-copies? find-object= find-renames? first-parent fixed-strings follow format= full-diff full-history full-index function-context g glob= graph grep-reflog= grep= histogram i i-still-use-this ignore-all-space ignore-blank-lines ignore-cr-at-eol ignore-matching-lines= ignore-missing ignore-space-at-eol ignore-space-change ignore-submodules? indent-heuristic inter-hunk-context= invert-grep irreversible-delete ita-invisible-in-index l= left-only left-right line-prefix= log-size m mailmap max-count= max-depth= max-parents= merge merges min-parents= minimal n= name-only name-status no-abbrev-commit no-color no-color-moved no-color-moved-ws no-decorate no-decorate-refs no-decorate-refs-exclude no-diff-merges no-expand-tabs no-ext-diff no-i-still-use-this no-indent-heuristic no-mailmap no-max-parents no-merges no-min-parents no-notes no-patch no-prefix no-quiet no-relative no-rename-empty no-renames no-source no-standard-notes no-textconv no-use-mailmap no-walk? not notes? numstat oneline output-indicator-context= output-indicator-new= output-indicator-old= output= p parents patch patch-with-raw patch-with-stat patience perl-regexp pickaxe-all pickaxe-regex pretty? q quiet raw reflog regexp-ignore-case relative-date relative? remerge-diff remotes? remove-empty rename-empty reverse right-only rotate-to= s shortstat show-linear-break? show-notes-by-default show-notes? show-pulls show-signature simplify-by-decoration simplify-merges since-as-filter= since= single-worktree skip-to= skip= source sparse src-prefix= standard-notes stat? stdin submodule? summary t tags? text textconv topo-order u unified= until= use-mailmap w walk-reflogs word-diff-regex= word-diff? ws-error-highlight= z"
  ],
  "show": [
   "usage: git log [<options>] [<revision-range>] [[--] <path>...]\n   or: git show [<options>] <object>...",
   "- B C D G= I= L= M O= R S= U= W X a abbrev-commit abbrev? anchored= b binary break-rewrites? c cc check clear-decorations color-moved-ws= color-moved? color-words? color? combined-all-paths compact-summary cumulative dd decorate decorate-refs-exclude= decorate-refs= default-prefix diff-algorithm= diff-filter= diff-merges= dirstat-by-file? dirstat? dst-prefix= encoding= expand-tabs= ext-diff find-copies-harder find-copies? find-object= find-renames? format= full-index function-context histogram i-still-use-this ignore-all-space ignore-blank-lines ignore-cr-at-eol ignore-matching-lines= ignore-space-at-eol ignore-space-change ignore-submodules? indent-heuristic inter-hunk-context= irreversible-delete ita-invisible-in-index l= line-prefix= m mailmap max-depth= minimal name-only name-status no-abbrev-commit no-color no-color-moved no-color-moved-ws no-decorate no-decorate-refs no-decorate-refs-exclude no-diff-merges no-expand-tabs no-ext-diff no-i-still-use-this no-indent-heuristic no-mailmap no-notes no-patch no-prefix no-quiet no-relative no-rename-empty no-renames no-source no-standard-notes no-textconv no-use-mailmap notes? numstat oneline output-indicator-context= output-indicator-new= output-indicator-old= output= p patch patch-with-raw patch-with-stat patience pickaxe-all pickaxe-regex pretty? q quiet raw relative? remerge-diff rename-empty rotate-to= s shortstat show-notes-by-default show-notes? show-signature skip-to= source src-prefix= standard-notes stat? submodule? summary t text textconv u unified= use-mailmap w word-diff-regex= word-diff? ws-error-highlight= z"
  ],
  "diff": [
   "usage: git diff [<options>] [<commit>] [--] [<path>...]\n   or: git diff [<options>] --cached [--merge-base] [<commit>] [--] [<path>...]\n   or: git diff [<options>] [--merge-base] <commit> [<commit>...] <commit> [--] [<path>...]\n   or: git diff [<options>] <commit>...<commit> [--] [<path>...]\n   or: git diff [<options>] <blob> <blob>\n   or: git diff [<options>] --no-index [--] <path> <path> [<pathspec>...]",
   "0 1 2 3 B C D G= I= M O= R S= U= W X a abbrev anchored= b base binary break-rewrites check color color-moved color-moved-ws= color-words compact-summary cumulative default-prefix diff-algorithm= diff-filter= dirstat dirstat-by-file dst-prefix= exit-code ext-diff find-copies find-copies-harder find-object= find-renames follow full-index function-context histogram ignore-all-space ignore-blank-lines ignore-cr-at-eol ignore-matching-lines= ignore-space-at-eol ignore-space-change ignore-submodules indent-heuristic inter-hunk-context= irreversible-delete ita-invisible-in-index ita-visible-in-index l= line-prefix= max-depth= minimal name-only name-status no-abbrev no-color no-color-moved no-color-moved-ws no-compact-summary no-exit-code no-ext-diff no-find-copies-harder no-follow no-full-index no-function-context no-ignore-matching-lines no-indent-heuristic no-patch no-prefix no-quiet no-relative no-rename-empty no-renames no-text no-textconv numstat ours output-indicator-context= output-indicator-new= output-indicator-old= output= p patch patch-with-raw patch-with-stat patience pickaxe-all pickaxe-regex quiet raw relative rename-empty rotate-to= s shortstat skip-to= src-prefix= stat stat-count= stat-graph-width= stat-name-width= stat-width= submodule summary text textconv theirs u unified w word-diff word-diff-regex= ws-error-highlight= z"
  ],
  "branch": [
   "usage: git branch [<options>] [-r | -a] [--merged] [--no-merged]\n   or: git branch [<options>] [-f] [--recurse-submodules] <branch-name> [<start-point>]\n   or: git branch [<options>] [-l] [<pattern>...]\n   or: git branch [<options>] [-r] (-d | -D) <branch-name>...\n   or: git branch [<options>] (-m | -M) [<old-branch>] <new-branch>\n   or: git branch [<options>] (-c | -C) [<old-branch>] <new-branch>\n   or: git branch [<options>] [-r | -a] [--points-at]\n   or: git branch [<options>] [-r | -a] [--format]",
   "- C D M a abbrev all c color column contains copy create-reflog d delete edit-description f force format= i ignore-case l list m merged move no-abbrev no-color no-column no-contains no-copy no-create-reflog no-delete no-edit-description no-force no-format no-ignore-case no-list no-merged no-move no-omit-empty no-points-at no-quiet no-recurse-submodules no-set-upstream no-set-upstream-to no-show-current no-sort no-track no-unset-upstream no-verbose omit-empty points-at= q quiet r recurse-submodules remotes set-upstream set-upstream-to= show-current sort= t? track? u= unset-upstream v verbose with without"
  ],
  "switch": [
   "usage: git switch [<options>] [<branch>]",
   "- C= c= conflict= create= d detach discard-changes f force force-create= guess ignore-other-worktrees m merge no-conflict no-create no-detach no-discard-changes no-force no-force-create no-guess no-ignore-other-worktrees no-merge no-orphan no-overwrite-ignore no-progress no-quiet no-recurse-submodules no-track orphan= overwrite-ignore progress q quiet recurse-submodules t? track?"
  ],
  "checkout": [
   "usage: git checkout [<options>] <branch>\n   or: git checkout [<options>] [<branch>] -- <file>...",
   "- 2 3 B= U= b= conflict= d detach f force guess ignore-other-worktrees ignore-skip-worktree-bits inter-hunk-context= l m merge no-conflict no-detach no-force no-guess no-ignore-other-worktrees no-ignore-skip-worktree-bits no-merge no-orphan no-overlay no-overwrite-ignore no-patch no-pathspec-file-nul no-pathspec-from-file no-progress no-quiet no-recurse-submodules no-track orphan= ours overlay overwrite-ignore p patch pathspec-file-nul pathspec-from-file= progress q quiet recurse-submodules t? theirs track? unified="
  ],
  "restore": [
   "usage: git restore [<options>] [--source=<branch>] <file>...",
   "- 2 3 S U= W conflict= ignore-skip-worktree-bits ignore-unmerged inter-hunk-context= m merge no-conflict no-ignore-skip-worktree-bits no-ignore-unmerged no-merge no-overlay no-patch no-pathspec-file-nul no-pathspec-from-file no-progress no-quiet no-recurse-submodules no-source no-staged no-worktree ours overlay p patch pathspec-file-nul pathspec-from-file= progress q quiet recurse-submodules s= source= staged theirs unified= worktree"
  ],
  "reset": [
   "usage: git reset [--mixed | --soft | --hard | --merge | --keep] [-q] [<commit>]\n   or: git reset [-q] [<tree-ish>] [--] <pathspec>...\n   or: git reset [-q] [--pathspec-from-file [--pathspec-file-nul]] [<tree-ish>]\n   or: git reset --patch [<tree-ish>] [--] [<pathspec>...]\n   or: DEPRECATED: git reset [-q] [--stdin [-z]] [<tree-ish>]",
   "- N U= hard intent-to-add inter-hunk-context= keep merge mixed no-intent-to-add no-patch no-pathspec-file-nul no-pathspec-from-file no-quiet no-recurse-submodules no-refresh no-stdin p patch pathspec-file-nul pathspec-from-file= q quiet recurse-submodules refresh soft stdin unified= z"
  ],
  "merge": [
   "usage: git merge [<options>] [<commit>...]\n   or: git merge --abort\n   or: git merge --continue",
   "- F= S? X= abort allow-unrelated-histories autostash cleanup= commit compact-summary continue e edit ff ff-only file= gpg-sign? into-name= log m= message= n no-abort no-allow-unrelated-histories no-autostash no-cleanup no-commit no-compact-summary no-continue no-edit no-ff no-gpg-sign no-into-name no-log no-message no-overwrite-ignore no-progress no-quiet no-quit no-rerere-autoupdate no-signoff no-squash no-stat no-strategy no-strategy-option no-summary no-verbose no-verify no-verify-signatures overwrite-ignore progress q quiet quit rerere-autoupdate s= signoff squash stat strategy-option= strategy= summary v verbose verify verify-signatures"
  ],
  "rebase": [
   "usage: git rebase [-i] [options] [--exec <cmd>] [--onto <newbase> | --keep-base] [<upstream> [<branch>]]\n   or: git rebase [-i] [options] [--exec <cmd>] [--onto <newbase>] --root [<branch>]\n   or: git rebase --continue | --abort | --skip | --edit-todo",
   "- C= S? X= abort allow-empty-message apply autosquash autostash committer-date-is-author-date continue edit-todo empty= exec= f ff force-rebase fork-point gpg-sign? i ignore-date ignore-whitespace interactive keep-base keep-empty m merge n no-allow-empty-message no-autosquash no-autostash no-committer-date-is-author-date no-exec no-ff no-force-rebase no-fork-point no-gpg-sign no-ignore-date no-ignore-whitespace no-keep-base no-keep-empty no-onto no-preserve-merges no-quiet no-reapply-cherry-picks no-rebase-merges no-rerere-autoupdate no-reschedule-failed-exec no-reset-author-date no-root no-signoff no-stat no-strategy no-strategy-option no-update-refs no-verbose no-verify no-whitespace onto= preserve-merges q quiet quit r? reapply-cherry-picks rebase-merges? rerere-autoupdate reschedule-failed-exec reset-author-date root s= show-current-patch signoff skip stat strategy-option= strategy= update-refs v verbose verify whitespace= x="
  ],
  "cherry-pick": [
   "usage: git cherry-pick [--edit] [-n] [-m <parent-number>] [-s] [-x] [--ff]\n                       [-S[<keyid>]] <commit>...\n   or: git cherry-pick (--continue | --skip | --abort | --quit)",
   "- S? X= abort allow-empty allow-empty-message cleanup= commit continue e edit empty= ff gpg-sign? keep-redundant-commits m= mainline= n no-allow-empty no-allow-empty-message no-cleanup no-commit no-edit no-ff no-gpg-sign no-keep-redundant-commits no-mainline no-rerere-autoupdate no-signoff no-strategy no-strategy-option quit rerere-autoupdate s signoff skip strategy-option= strategy= x"
  ],
  "revert": [
   "usage: git revert [--[no-]edit] [-n] [-m <parent-number>] [-s] [-S[<keyid>]] <commit>...\n   or: git revert (--continue | --skip | --abort | --quit)",
   "- S? X= abort cleanup= commit continue e edit gpg-sign? m= mainline= n no-cleanup no-commit no-edit no-gpg-sign no-mainline no-reference no-rerere-autoupdate no-signoff no-strategy no-strategy-option quit reference rerere-autoupdate s signoff skip strategy-option= strategy="
  ],
  "stash": [
   "usage: git stash list [<log-options>]\n   or: git stash show [-u | --include-untracked | --only-untracked] [<diff-options>] [<stash>]\n   or: git stash drop [-q | --quiet] [<stash>]\n   or: git stash pop [--index] [-q | --quiet] [<stash>]\n   or: git stash apply [--index] [-q | --quiet] [<stash>]\n   or: git stash branch <branchname> [<stash>]\n   or: git stash [push [-p | --patch] [-S | --staged] [-k | --[no-]keep-index] [-q | --quiet]\n                 [-u | --include-untracked] [-a | --all] [(-m | --message) <message>]\n                 [--pathspec-from-file=<file> [--pathspec-file-nul]]\n                 [--] [<pathspec>...]]\n   or: git stash save [-p | --patch] [-S | --staged] [-k | --[no-]keep-index] [-q | --quiet]\n                 [-u | --include-untracked] [-a | --all] [<message>]",
   "- S U= a all include-untracked index inter-hunk-context= k keep-index m= message= no-include-untracked no-keep-index only-untracked p patch pathspec-file-nul pathspec-from-file= print q quiet staged to-ref u unified="
  ],
  "tag": [
   "usage: git tag [-a | -s | -u <key-id>] [-f] [-m <msg> | -F <file>] [-e]\n               [(--trailer <token>[(=|:)<value>])...]\n               <tagname> [<commit> | <object>]\n   or: git tag -d <tagname>...\n   or: git tag [-n[<num>]] -l [--contains <commit>] [--no-contains <commit>]\n               [--points-at <object>] [--column[=<options>] | --no-column]\n               [--create-reflog] [--sort=<key>] [--format=<format>]\n               [--merged <commit>] [--no-merged <commit>] [<pattern>...]\n   or: git tag -v [--format=<format>] <tagname>...",
   "- F= a annotate cleanup= color column contains create-reflog d delete e edit f file= force format= i ignore-case l list local-user= m= merged message= n no-annotate no-cleanup no-color no-column no-contains no-create-reflog no-edit no-file no-force no-format no-ignore-case no-local-user no-merged no-omit-empty no-points-at no-sign no-sort omit-empty points-at s sign sort= trailer= u= v verify with without"
  ],
  "reflog": [
   "usage: git reflog [show] [<log-options>] [<ref>]\n   or: git reflog list\n   or: git reflog exists <ref>\n   or: git reflog write <ref> <old-oid> <new-oid> <message>\n   or: git reflog delete [--rewrite] [--updateref]\n                         [--dry-run | -n] [--verbose] <ref>@{<specifier>}...\n   or: git reflog drop [--all [--single-worktree] | <refs>...]\n   or: git reflog expire [--expire=<time>] [--expire-unreachable=<time>]\n                         [--rewrite] [--updateref] [--stale-fix]\n                         [--dry-run | -n] [--verbose] [--all [--single-worktree] | <refs>...]",
   ""
  ],
  "rm": [
   "usage: git rm [-f | --force] [-n] [-r] [--cached] [--ignore-unmatch]\n              [--quiet] [--pathspec-from-file=<file> [--pathspec-file-nul]]\n              [--] [<pathspec>...]",
   "- cached dry-run f force ignore-unmatch n no-cached no-dry-run no-force no-ignore-unmatch no-pathspec-file-nul no-pathspec-from-file no-quiet no-sparse pathspec-file-nul pathspec-from-file= q quiet r sparse"
  ],
  "mv": [
   "usage: git mv [-v] [-f] [-n] [-k] <source> <destination>\n   or: git mv [-v] [-f] [-n] [-k] <source>... <destination-directory>",
   "- dry-run f force k n no-dry-run no-force no-sparse no-verbose sparse v verbose"
  ],
  "remote": [
   "usage: git remote [-v | --verbose]\n   or: git remote add [-t <branch>] [-m <master>] [-f] [--tags | --no-tags] [--mirror=<fetch|push>] <name> <url>\n   or: git remote rename [--[no-]progress] <old> <new>\n   or: git remote remove <name>\n   or: git remote set-head <name> (-a | --auto | -d | --delete | <branch>)\n   or: git remote [-v | --verbose] show [-n] <name>\n   or: git remote prune [-n | --dry-run] <name>\n   or: git remote [-v | --verbose] update [-p | --prune] [(<group> | <remote>)...]\n   or: git remote set-branches [--add] <name> <branch>...\n   or: git remote get-url [--push] [--all] <name>\n   or: git remote set-url [--push] <name> <newurl> [<oldurl>]\n   or: git remote set-url --add <name> <newurl>",
   "no-verbose v verbose"
  ],
  "config": [
   "usage: git config list [<file-option>] [<display-option>] [--includes]\n   or: git config get [<file-option>] [<display-option>] [--includes] [--all] [--regexp] [--value=<pattern>] [--fixed-value] [--default=<default>] [--url=<url>] <name>\n   or: git config set [<file-option>] [--type=<type>] [--all] [--value=<pattern>] [--fixed-value] <name> <value>\n   or: git config unset [<file-option>] [--all] [--value=<pattern>] [--fixed-value] <name>\n   or: git config rename-section [<file-option>] <old-name> <new-name>\n   or: git config remove-section [<file-option>] <name>\n   or: git config edit [<file-option>]\n   or: git config [<file-option>] --get-colorbool <name> [<stdout-is-tty>]",
   ""
  ],
  "blame": [
   "usage: git blame [<options>] [<rev-opts>] [<rev>] [--] <file>",
   "- C L= M S= abbrev b c color-by-age color-lines contents= date= e encoding= f first-parent h ignore-rev= ignore-revs-file= incremental l line-porcelain minimal n no-abbrev no-color-by-age no-color-lines no-contents no-ignore-rev no-ignore-revs-file no-incremental no-line-porcelain no-minimal no-porcelain no-progress no-root no-score-debug no-show-email no-show-name no-show-number no-show-stats p porcelain progress reverse= root s score-debug show-email show-name show-number show-stats t w"
  ],
  "fetch": [
   "usage: git fetch [<options>] [<repository> [<refspec>...]]\n   or: git fetch [<options>] <group>\n   or: git fetch --multiple [<options>] [(<repository> | <group>)...]\n   or: git fetch --all [<options>]",
   "- 4 6 P a all append atomic auto-gc auto-maintenance deepen= depth= dry-run f filter= force ipv4 ipv6 j= jobs= k keep m multiple n negotiate-only negotiation-tip= no-all no-append no-atomic no-auto-gc no-auto-maintenance no-deepen no-depth no-dry-run no-filter no-force no-jobs no-keep no-multiple no-negotiate-only no-negotiation-tip no-porcelain no-prefetch no-progress no-prune no-prune-tags no-quiet no-recurse-submodules no-recurse-submodules-default no-server-option no-set-upstream no-shallow-exclude no-shallow-since no-show-forced-updates no-stdin no-submodule-prefix no-tags no-update-head-ok no-update-shallow no-upload-pack no-verbose no-write-commit-graph no-write-fetch-head o= p porcelain prefetch progress prune prune-tags q quiet recurse-submodules recurse-submodules-default= refetch refmap= server-option= set-upstream shallow-exclude= shallow-since= show-forced-updates stdin submodule-prefix= t tags u unshallow update-head-ok update-shallow upload-pack= v verbose write-commit-graph write-fetch-head"
  ],
  "pull": [
   "usage: git pull [<options>] [<repository> [<refspec>...]]",
   "- 4 6 S? X= a all allow-unrelated-histories append atomic autostash cleanup= commit compact-summary deepen= depth= dry-run e edit f ff ff-only force gpg-sign? ipv4 ipv6 j? jobs? k keep log n negotiate-only negotiation-tip= no-all no-allow-unrelated-histories no-append no-autostash no-cleanup no-commit no-compact-summary no-deepen no-depth no-dry-run no-edit no-ff no-force no-gpg-sign no-ipv4 no-ipv6 no-jobs no-keep no-log no-negotiation-tip no-progress no-prune no-quiet no-rebase no-recurse-submodules no-server-option no-set-upstream no-shallow-exclude no-shallow-since no-show-forced-updates no-signoff no-squash no-stat no-strategy no-strategy-option no-summary no-tags no-update-shallow no-upload-pack no-verbose no-verify no-verify-signatures o= p porcelain prefetch progress prune q quiet r? rebase? recurse-submodules refmap= s= server-option= set-upstream shallow-exclude= shallow-since= show-forced-updates signoff squash stat strategy-option= strategy= summary t tags unshallow update-shallow upload-pack= v verbose verify verify-signatures"
  ],
  "push": [
   "usage: git push [<options>] [<repository> [<refspec>...]]",
   "- 4 6 all atomic branches d delete dry-run exec= f follow-tags force force-if-includes force-with-lease ipv4 ipv6 mirror n no-all no-atomic no-branches no-delete no-dry-run no-exec no-follow-tags no-force no-force-if-includes no-force-with-lease no-mirror no-porcelain no-progress no-prune no-push-option no-quiet no-receive-pack no-recurse-submodules no-repo no-set-upstream no-signed no-tags no-thin no-verbose no-verify o= porcelain progress prune push-option= q quiet receive-pack= recurse-submodules= repo= set-upstream signed tags thin u v verbose verify"
  ],
  "rev-parse": [
   "usage: git rev-parse --parseopt [<options>] -- [<args>...]\n   or: git rev-parse --sq-quote [<arg>...]\n   or: git rev-parse [<options>] [<arg>...]",
   "git-completion-helper-all"
  ]
 }
};
export const TERRAFORM = {
 "all": "init validate plan apply destroy console fmt force-unlock get graph import login logout metadata modules output providers query refresh show stacks state taint test untaint version workspace",
 "cmd": {
  "init": "backend backend-config= force-copy from-module= get ignore-remote-version input json lock lock-timeout= lockfile= migrate-state no-color plugin-dir reconfigure test-directory= upgrade",
  "fmt": "check diff list no-color recursive write",
  "validate": "json no-color no-tests query test-directory=",
  "plan": "compact-warnings destroy detailed-exitcode generate-config-out= input lock lock-timeout= no-color out= parallelism= refresh refresh-only replace= state= target= var-file= var=",
  "apply": "auto-approve backup= compact-warnings destroy detailed-exitcode generate-config-out= input lock lock-timeout= no-color out= parallelism= refresh refresh-only replace= state-out= state= target= var-file= var=",
  "destroy": "auto-approve backup= compact-warnings destroy detailed-exitcode generate-config-out= input lock lock-timeout= no-color out= parallelism= refresh refresh-only replace= state-out= state= target= var-file= var=",
  "output": "json no-color raw state=",
  "show": "json no-color",
  "refresh": "compact-warnings input lock lock-timeout= no-color parallelism= state target= var-file= var=",
  "import": "config= ignore-remote-version input lock lock-timeout= no-color state var-file= var=",
  "force-unlock": "force",
  "version": "json",
  "workspace": "",
  "state": "",
  "state list": "id= state=",
  "state show": "state=",
  "state rm": "backup= dry-run ignore-remote-version lock lock-timeout= state=",
  "state mv": "dry-run ignore-remote-version lock lock-timeout= state"
 }
};
export const GNU = {
 "ls": [
  "ls [OPTION]... [FILE]...",
  "1 A B C D F G H I= L N Q R S T= U X Z a all almost-all append-exe author b block-size= c classify color? context d dereference dereference-command-line dereference-command-line-symlink-to-dir directory dired escape f file-type format= full-time g group-directories-first h help hide-control-chars hide= human-readable hyperlink? i ignore-backups ignore= indicator-style= inode k kibibytes l literal m n no-group numeric-uid-gid o p= q quote-name quoting-style= r recursive reverse s show-control-chars si size sort= t tabsize= time-style= time= u v version w= width= x"
 ],
 "cat": [
  "cat [OPTION]... [FILE]...",
  "A E T b e help n number number-nonblank s show-all show-ends show-nonprinting show-tabs squeeze-blank t u v version"
 ],
 "head": [
  "head [OPTION]... [FILE]...",
  "bytes= c= help lines= n= q quiet v verbose version z zero-terminated"
 ],
 "tail": [
  "tail [OPTION]... [FILE]...",
  "F bytes= c= f? follow? help lines= max-unchanged-stats= n= pid= q quiet retry s= sleep-interval= v verbose version z zero-terminated"
 ],
 "wc": [
  "wc [OPTION]... [FILE]...",
  "L bytes c chars files0-from= help l lines m max-line-length version w words"
 ],
 "sort": [
  "sort [OPTION]... [FILE]...",
  "C= M R S= T= V b batch-size= buffer-size= c check check= compress-program= d debug dictionary-order f field-separator= files0-from= g general-numeric-sort h help human-numeric-sort i ignore-case ignore-leading-blanks ignore-nonprinting k= key= m merge month-sort n numeric-sort o= output= parallel= r random-sort random-source= reverse s sort= stable t= temporary-directory= u unique version version-sort z zero-terminated"
 ],
 "uniq": [
  "uniq [OPTION]... [INPUT [OUTPUT]]",
  "D all-repeated? c check-chars= count d f= group? help i ignore-case repeated s= skip-chars= skip-fields= u unique version w= z zero-terminated"
 ],
 "cut": [
  "cut OPTION... [FILE]...",
  "M b= bytes= c= characters= complement d= delimiter= f= fields= help n only-delimited output-delimiter= s version z zero-terminated"
 ],
 "tr": [
  "tr [OPTION]... SET1 [SET2]",
  "C c complement d delete help s squeeze-repeats t truncate-set1 version"
 ],
 "grep": [
  "grep [OPTION]... PATTERN [FILE]...",
  "A= B= C= D= E F G H I L N= P R T U V Z a after-context= b basic-regexp before-context= binary binary-files= byte-offset c color? colour? context= count d= dereference-recursive devices= directories= e= exclude-dir= exclude-from= exclude= extended-regexp f= file= files-with-matches files-without-match fixed-strings h help i ignore-case include= initial-tab invert-match l label= line-buffered line-number line-regexp m= max-count= n no-filename no-messages null null-data o only-matching perl-regexp q quiet r recursive regexp= s text u unix-byte-offsets v version w with-filename word-regexp x z"
 ],
 "tee": [
  "tee [OPTION]... [FILE]...",
  "a append help i ignore-interrupts output-error? p version"
 ],
 "mkdir": [
  "mkdir [OPTION]... DIRECTORY...",
  "Z context? help m= mode= p parents v verbose version"
 ],
 "rmdir": [
  "rmdir [OPTION]... DIRECTORY...",
  "help ignore-fail-on-non-empty p parents v verbose version"
 ],
 "touch": [
  "touch [OPTION]... FILE...",
  "a c d= date= f h help m no-create no-dereference r= reference= t= time= version"
 ],
 "rm": [
  "rm [OPTION]... [FILE]...",
  "I R d dir f force help i interactive? no-preserve-root one-file-system preserve-root? r recursive v verbose version"
 ],
 "cp": [
  "cp [OPTION]... [-T] SOURCE DEST",
  "H L P R S= T Z a archive attributes-only b backup? context? copy-contents d dereference f force help i interactive l link n no-clobber no-dereference no-preserve= no-target-directory one-file-system p parents preserve? r recursive reflink? remove-destination s sparse= strip-trailing-slashes suffix= symbolic-link t= target-directory= u update v verbose version x"
 ],
 "mv": [
  "mv [OPTION]... [-T] SOURCE DEST",
  "S= T Z b backup? context f force help i interactive n no-clobber no-target-directory strip-trailing-slashes suffix= t= target-directory= u update v verbose version"
 ],
 "chmod": [
  "chmod [OPTION]... MODE[,MODE]... FILE...",
  "R c changes f help no-preserve-root preserve-root recursive reference= silent v verbose version"
 ],
 "chown": [
  "chown [OPTION]... [OWNER][:[GROUP]] FILE...",
  "H L P R c changes dereference f from= h help no-dereference no-preserve-root preserve-root recursive reference= silent v verbose version"
 ],
 "stat": [
  "stat [OPTION]... FILE...",
  "L append-exe c cached= dereference f file-system help printf= t terse version"
 ],
 "du": [
  "du [OPTION]... [FILE]...",
  "0 B= D H L P S X= a all apparent-size b block-size= bytes c count-links d= dereference dereference-args exclude-from= exclude= files0-from= h help human-readable inodes k l m max-depth= no-dereference null one-file-system s separate-dirs si summarize t= threshold= time time-style= time= total version x"
 ],
 "df": [
  "df [OPTION]... [FILE]...",
  "B= H P T a all block-size= exclude-type= h help human-readable i inodes k l local no-sync output? portability print-type si sync t= total type= v version x="
 ],
 "truncate": [
  "truncate OPTION... FILE...",
  "c help io-blocks no-create o r= reference= s= size= version"
 ],
 "base64": [
  "base64 [OPTION]... [FILE]",
  "d decode help i ignore-garbage version w= wrap="
 ],
 "diff": [
  "diff [OPTION]... FILES",
  "B C? D= E F= GTYPE-group-format= I= LTYPE-line-format= N S= T U? W= X= Z a b binary brief c color? context? d e ed exclude-from= exclude= expand-tabs from-file= help horizon-lines= i ifdef= ignore-all-space ignore-blank-lines ignore-case ignore-file-name-case ignore-matching-lines= ignore-space-change ignore-tab-expansion ignore-trailing-space initial-tab l label left-column line-format= minimal n new-file no-dereference no-ignore-file-name-case normal p paginate palette= q r rcs recursive report-identical-files s show-c-function show-function-line= side-by-side speed-large-files starting-file= strip-trailing-cr suppress-blank-empty suppress-common-lines t tabsize= text to-file= u unidirectional-new-file unified? v version w width= x= y"
 ],
 "curl": [
  "",
  "# 0 1 2 3 4 6 : A= B C= D= E= F= G H= I J K= L M N O P= Q= R S T= U= V X= Y= Z a abstract-unix-socket= alt-svc= anyauth append aws-sigv4= b= basic c= ca-native cacert= capath= cert-status cert-type= cert= ciphers= compressed compressed-ssh config= connect-timeout= connect-to= continue-at= cookie-jar= cookie= create-dirs create-file-mode= crlf crlfile= curves= d= data-ascii= data-binary= data-raw= data-urlencode= data= delegation= digest disable disable-eprt disable-epsv disallow-username-in-url dns-interface= dns-ipv4-addr= dns-ipv6-addr= dns-servers= doh-cert-status doh-insecure doh-url= dump-ca-embed dump-header= e= ech= egd-file= engine= etag-compare= etag-save= expect100-timeout= f fail fail-early fail-with-body false-start follow form-escape form-string= form= ftp-account= ftp-alternative-to-user= ftp-create-dirs ftp-method= ftp-pasv ftp-port= ftp-pret ftp-skip-pasv-ip ftp-ssl-ccc ftp-ssl-ccc-mode= ftp-ssl-control g get globoff h= happy-eyeballs-timeout-ms= haproxy-clientip= haproxy-protocol head header= help= hostpubmd5= hostpubsha256= hsts= http0.9 http1.0 http1.1 http2 http2-prior-knowledge http3 http3-only i ignore-content-length insecure interface= ip-tos= ipfs-gateway= ipv4 ipv6 j json= junk-session-cookies k keepalive-cnt= keepalive-time= key-type= key= knownhosts= krb= l libcurl= limit-rate= list-only local-port= location location-trusted login-options= m= mail-auth= mail-from= mail-rcpt-allowfails mail-rcpt= manual max-filesize= max-redirs= max-time= metalink mptcp n negotiate netrc netrc-file= netrc-optional next no-alpn no-buffer no-clobber no-keepalive no-npn no-progress-meter no-sessionid noproxy= ntlm ntlm-wb o= oauth2-bearer= out-null output-dir= output= p parallel parallel-immediate parallel-max-host= parallel-max= pass= path-as-is pinnedpubkey= post301 post302 post303 preproxy= progress-bar proto-default= proto-redir= proto= proxy-anyauth proxy-basic proxy-ca-native proxy-cacert= proxy-capath= proxy-cert-type= proxy-cert= proxy-ciphers= proxy-crlfile= proxy-digest proxy-header= proxy-http2 proxy-insecure proxy-key-type= proxy-key= proxy-negotiate proxy-ntlm proxy-pass= proxy-pinnedpubkey= proxy-service-name= proxy-ssl-allow-beast proxy-ssl-auto-client-cert proxy-tls13-ciphers= proxy-tlsauthtype= proxy-tlspassword= proxy-tlsuser= proxy-tlsv1 proxy-user= proxy1.0= proxy= proxytunnel pubkey= q quote= r= random-file= range= rate= raw referer= remote-header-name remote-name remote-name-all remote-time remove-on-error request-target= request= resolve= retry-all-errors retry-connrefused retry-delay= retry-max-time= retry= s sasl-authzid= sasl-ir service-name= show-error show-headers sigalgs= silent skip-existing socks4= socks4a= socks5-basic socks5-gssapi socks5-gssapi-nec socks5-gssapi-service= socks5-hostname= socks5= speed-limit= speed-time= ssl ssl-allow-beast ssl-auto-client-cert ssl-no-revoke ssl-reqd ssl-revoke-best-effort ssl-sessions= sslv2 sslv3 stderr= styled-output suppress-connect-headers t= tcp-fastopen tcp-nodelay telnet-option= tftp-blksize= tftp-no-options time-cond= tls-earlydata tls-max= tls13-ciphers= tlsauthtype= tlspassword= tlsuser= tlsv1 tlsv1.0 tlsv1.1 tlsv1.2 tlsv1.3 tr-encoding trace-ascii= trace-config= trace-ids trace-time trace= u= unix-socket= upload-file= upload-flags= url-query= url= use-ascii user-agent= user= v variable= verbose version vlan-priority= w= write-out= x= xattr y= z="
 ],
 "sed": [
  "sed [OPTION]... {script-only-if-no-other-script} [input-file]...",
  "E b binary debug e= expression= f= follow-symlinks help i? in-place? l= line-length= n null-data posix quiet r regexp-extended s sandbox separate u unbuffered version z"
 ]
};
export const AWS = {
 "all": "accessanalyzer account acm acm-pca aiops amp amplify amplifybackend amplifyuibuilder apigateway apigatewaymanagementapi apigatewayv2 appconfig appconfigdata appfabric appflow appintegrations application-autoscaling application-insights application-signals applicationcostprofiler appmesh apprunner appstream appsync arc-region-switch arc-zonal-shift artifact athena auditmanager autoscaling autoscaling-plans b2bi backup backup-gateway backupsearch batch bcm-dashboards bcm-data-exports bcm-pricing-calculator bcm-recommended-actions bedrock bedrock-agent bedrock-agent-runtime bedrock-agentcore bedrock-agentcore-control bedrock-data-automation bedrock-data-automation-runtime bedrock-runtime billing billingconductor braket budgets ce chatbot chime chime-sdk-identity chime-sdk-media-pipelines chime-sdk-meetings chime-sdk-messaging chime-sdk-voice cleanrooms cleanroomsml cli-dev cloud9 cloudcontrol clouddirectory cloudformation cloudfront cloudfront-keyvaluestore cloudhsm cloudhsmv2 cloudsearch cloudsearchdomain cloudtrail cloudtrail-data cloudwatch codeartifact codebuild codecatalyst codecommit codeconnections codedeploy codeguru-reviewer codeguru-security codeguruprofiler codepipeline codestar-connections codestar-notifications cognito-identity cognito-idp cognito-sync comprehend comprehendmedical compute-optimizer compute-optimizer-automation config configservice configure connect connect-contact-lens connectcampaigns connectcampaignsv2 connectcases connectparticipant controlcatalog controltower cost-optimization-hub cur customer-profiles databrew dataexchange datapipeline datasync datazone dax ddb deadline deploy detective devicefarm devops-guru directconnect discovery dlm dms docdb docdb-elastic drs ds ds-data dsql dynamodb dynamodbstreams ebs ec2 ec2-instance-connect ecr ecr-public ecs efs eks eks-auth elasticache elasticbeanstalk elb elbv2 emr emr-containers emr-serverless entityresolution es events evidently evs finspace finspace-data firehose fis fms forecast forecastquery frauddetector freetier fsx gamelift gameliftstreams geo-maps geo-places geo-routes glacier globalaccelerator glue grafana greengrass greengrassv2 groundstation guardduty health healthlake help history iam identitystore imagebuilder importexport inspector inspector-scan inspector2 internetmonitor invoicing iot iot-data iot-jobs-data iot-managed-integrations iotanalytics iotdeviceadvisor iotevents iotevents-data iotfleetwise iotsecuretunneling iotsitewise iotthingsgraph iottwinmaker iotwireless ivs ivs-realtime ivschat kafka kafkaconnect kendra kendra-ranking keyspaces keyspacesstreams kinesis kinesis-video-archived-media kinesis-video-media kinesis-video-signaling kinesis-video-webrtc-storage kinesisanalytics kinesisanalyticsv2 kinesisvideo kms lakeformation lambda launch-wizard lex-models lex-runtime lexv2-models lexv2-runtime license-manager license-manager-linux-subscriptions license-manager-user-subscriptions lightsail location login logs lookoutequipment m2 machinelearning macie2 mailmanager managedblockchain managedblockchain-query marketplace-agreement marketplace-catalog marketplace-deployment marketplace-entitlement marketplace-reporting marketplacecommerceanalytics mediaconnect mediaconvert medialive mediapackage mediapackage-vod mediapackagev2 mediastore mediastore-data mediatailor medical-imaging memorydb meteringmarketplace mgh mgn migration-hub-refactor-spaces migrationhub-config migrationhuborchestrator migrationhubstrategy mpa mq mturk mwaa mwaa-serverless neptune neptune-graph neptunedata network-firewall networkflowmonitor networkmanager networkmonitor notifications notificationscontacts nova-act oam observabilityadmin odb omics opensearch opensearchserverless opsworks-cm organizations osis outposts panorama partnercentral-account partnercentral-benefits partnercentral-channel partnercentral-selling payment-cryptography payment-cryptography-data pca-connector-ad pca-connector-scep pcs personalize personalize-events personalize-runtime pi pinpoint pinpoint-email pinpoint-sms-voice pinpoint-sms-voice-v2 pipes polly pricing proton qapps qbusiness qconnect quicksight ram rbin rds rds-data redshift redshift-data redshift-serverless rekognition repostspace resiliencehub resource-explorer-2 resource-groups resourcegroupstaggingapi rolesanywhere route53 route53-recovery-cluster route53-recovery-control-config route53-recovery-readiness route53domains route53globalresolver route53profiles route53resolver rtbfabric rum s3 s3api s3control s3outposts s3tables s3vectors sagemaker sagemaker-a2i-runtime sagemaker-edge sagemaker-featurestore-runtime sagemaker-geospatial sagemaker-metrics sagemaker-runtime savingsplans scheduler schemas sdb secretsmanager security-ir securityhub securitylake serverlessrepo service-quotas servicecatalog servicecatalog-appregistry servicediscovery ses sesv2 shield signer signin simspaceweaver snow-device-management snowball sns socialmessaging sqs ssm ssm-contacts ssm-guiconnect ssm-incidents ssm-quicksetup ssm-sap sso sso-admin sso-oidc stepfunctions storagegateway sts supplychain support support-app swf synthetics taxsettings textract timestream-influxdb timestream-query timestream-write tnb transcribe transfer translate trustedadvisor verifiedpermissions voice-id vpc-lattice waf waf-regional wafv2 wellarchitected wickr wisdom workdocs workmail workmailmessageflow workspaces workspaces-instances workspaces-thin-client workspaces-web xray",
 "ops": {
  "iam": "accept-delegation-request add-client-id-to-open-id-connect-provider add-role-to-instance-profile add-user-to-group associate-delegation-request attach-group-policy attach-role-policy attach-user-policy change-password create-access-key create-account-alias create-delegation-request create-group create-instance-profile create-login-profile create-open-id-connect-provider create-policy create-policy-version create-role create-saml-provider create-service-linked-role create-service-specific-credential create-user create-virtual-mfa-device deactivate-mfa-device delete-access-key delete-account-alias delete-account-password-policy delete-group delete-group-policy delete-instance-profile delete-login-profile delete-open-id-connect-provider delete-policy delete-policy-version delete-role delete-role-permissions-boundary delete-role-policy delete-saml-provider delete-server-certificate delete-service-linked-role delete-service-specific-credential delete-signing-certificate delete-ssh-public-key delete-user delete-user-permissions-boundary delete-user-policy delete-virtual-mfa-device detach-group-policy detach-role-policy detach-user-policy disable-organizations-root-credentials-management disable-organizations-root-sessions disable-outbound-web-identity-federation enable-mfa-device enable-organizations-root-credentials-management enable-organizations-root-sessions enable-outbound-web-identity-federation generate-credential-report generate-organizations-access-report generate-service-last-accessed-details get-access-key-last-used get-account-authorization-details get-account-password-policy get-account-summary get-context-keys-for-custom-policy get-context-keys-for-principal-policy get-credential-report get-delegation-request get-group get-group-policy get-human-readable-summary get-instance-profile get-login-profile get-mfa-device get-open-id-connect-provider get-organizations-access-report get-outbound-web-identity-federation-info get-policy get-policy-version get-role get-role-policy get-saml-provider get-server-certificate get-service-last-accessed-details get-service-last-accessed-details-with-entities get-service-linked-role-deletion-status get-ssh-public-key get-user get-user-policy list-access-keys list-account-aliases list-attached-group-policies list-attached-role-policies list-attached-user-policies list-delegation-requests list-entities-for-policy list-group-policies list-groups list-groups-for-user list-instance-profile-tags list-instance-profiles list-instance-profiles-for-role list-mfa-device-tags list-mfa-devices list-open-id-connect-provider-tags list-open-id-connect-providers list-organizations-features list-policies list-policies-granting-service-access list-policy-tags list-policy-versions list-role-policies list-role-tags list-roles list-saml-provider-tags list-saml-providers list-server-certificate-tags list-server-certificates list-service-specific-credentials list-signing-certificates list-ssh-public-keys list-user-policies list-user-tags list-users list-virtual-mfa-devices put-group-policy put-role-permissions-boundary put-role-policy put-user-permissions-boundary put-user-policy reject-delegation-request remove-client-id-from-open-id-connect-provider remove-role-from-instance-profile remove-user-from-group reset-service-specific-credential resync-mfa-device send-delegation-token set-default-policy-version set-security-token-service-preferences simulate-custom-policy simulate-principal-policy tag-instance-profile tag-mfa-device tag-open-id-connect-provider tag-policy tag-role tag-saml-provider tag-server-certificate tag-user untag-instance-profile untag-mfa-device untag-open-id-connect-provider untag-policy untag-role untag-saml-provider untag-server-certificate untag-user update-access-key update-account-password-policy update-assume-role-policy update-delegation-request update-group update-login-profile update-open-id-connect-provider-thumbprint update-role update-role-description update-saml-provider update-server-certificate update-service-specific-credential update-signing-certificate update-ssh-public-key update-user upload-server-certificate upload-signing-certificate upload-ssh-public-key",
  "s3api": "abort-multipart-upload complete-multipart-upload copy-object create-bucket create-bucket-metadata-configuration create-bucket-metadata-table-configuration create-multipart-upload create-session delete-bucket delete-bucket-analytics-configuration delete-bucket-cors delete-bucket-encryption delete-bucket-intelligent-tiering-configuration delete-bucket-inventory-configuration delete-bucket-lifecycle delete-bucket-metadata-configuration delete-bucket-metadata-table-configuration delete-bucket-metrics-configuration delete-bucket-ownership-controls delete-bucket-policy delete-bucket-replication delete-bucket-tagging delete-bucket-website delete-object delete-object-tagging delete-objects delete-public-access-block get-bucket-abac get-bucket-accelerate-configuration get-bucket-acl get-bucket-analytics-configuration get-bucket-cors get-bucket-encryption get-bucket-intelligent-tiering-configuration get-bucket-inventory-configuration get-bucket-lifecycle get-bucket-lifecycle-configuration get-bucket-location get-bucket-logging get-bucket-metadata-configuration get-bucket-metadata-table-configuration get-bucket-metrics-configuration get-bucket-notification get-bucket-notification-configuration get-bucket-ownership-controls get-bucket-policy get-bucket-policy-status get-bucket-replication get-bucket-request-payment get-bucket-tagging get-bucket-versioning get-bucket-website get-object get-object-acl get-object-attributes get-object-legal-hold get-object-lock-configuration get-object-retention get-object-tagging get-object-torrent get-public-access-block head-bucket head-object list-bucket-analytics-configurations list-bucket-intelligent-tiering-configurations list-bucket-inventory-configurations list-bucket-metrics-configurations list-buckets list-directory-buckets list-multipart-uploads list-object-versions list-objects list-objects-v2 list-parts put-bucket-abac put-bucket-accelerate-configuration put-bucket-acl put-bucket-analytics-configuration put-bucket-cors put-bucket-encryption put-bucket-intelligent-tiering-configuration put-bucket-inventory-configuration put-bucket-lifecycle put-bucket-lifecycle-configuration put-bucket-logging put-bucket-metrics-configuration put-bucket-notification put-bucket-notification-configuration put-bucket-ownership-controls put-bucket-policy put-bucket-replication put-bucket-request-payment put-bucket-tagging put-bucket-versioning put-bucket-website put-object put-object-acl put-object-legal-hold put-object-lock-configuration put-object-retention put-object-tagging put-public-access-block rename-object restore-object select-object-content update-bucket-metadata-inventory-table-configuration update-bucket-metadata-journal-table-configuration upload-part upload-part-copy write-get-object-response",
  "ec2": "accept-address-transfer accept-capacity-reservation-billing-ownership accept-reserved-instances-exchange-quote accept-transit-gateway-multicast-domain-associations accept-transit-gateway-peering-attachment accept-transit-gateway-vpc-attachment accept-vpc-endpoint-connections accept-vpc-peering-connection advertise-byoip-cidr allocate-address allocate-hosts allocate-ipam-pool-cidr apply-security-groups-to-client-vpn-target-network assign-ipv6-addresses assign-private-ip-addresses assign-private-nat-gateway-address associate-address associate-capacity-reservation-billing-owner associate-client-vpn-target-network associate-dhcp-options associate-enclave-certificate-iam-role associate-iam-instance-profile associate-instance-event-window associate-ipam-byoasn associate-ipam-resource-discovery associate-nat-gateway-address associate-route-server associate-route-table associate-security-group-vpc associate-subnet-cidr-block associate-transit-gateway-multicast-domain associate-transit-gateway-policy-table associate-transit-gateway-route-table associate-trunk-interface associate-vpc-cidr-block attach-classic-link-vpc attach-internet-gateway attach-network-interface attach-verified-access-trust-provider attach-volume attach-vpn-gateway authorize-client-vpn-ingress authorize-security-group-egress authorize-security-group-ingress bundle-instance cancel-bundle-task cancel-capacity-reservation cancel-capacity-reservation-fleets cancel-conversion-task cancel-declarative-policies-report cancel-export-task cancel-image-launch-permission cancel-import-task cancel-reserved-instances-listing cancel-spot-fleet-requests cancel-spot-instance-requests confirm-product-instance copy-fpga-image copy-image copy-snapshot copy-volumes create-capacity-manager-data-export create-capacity-reservation create-capacity-reservation-by-splitting create-capacity-reservation-fleet create-carrier-gateway create-client-vpn-endpoint create-client-vpn-route create-coip-cidr create-coip-pool create-customer-gateway create-default-subnet create-default-vpc create-delegate-mac-volume-ownership-task create-dhcp-options create-egress-only-internet-gateway create-fleet create-flow-logs create-fpga-image create-image create-image-usage-report create-instance-connect-endpoint create-instance-event-window create-instance-export-task create-internet-gateway create-interruptible-capacity-reservation-allocation create-ipam create-ipam-external-resource-verification-token create-ipam-policy create-ipam-pool create-ipam-prefix-list-resolver create-ipam-prefix-list-resolver-target create-ipam-resource-discovery create-ipam-scope create-key-pair create-launch-template create-launch-template-version create-local-gateway-route create-local-gateway-route-table create-local-gateway-route-table-virtual-interface-group-association create-local-gateway-route-table-vpc-association create-local-gateway-virtual-interface create-local-gateway-virtual-interface-group create-mac-system-integrity-protection-modification-task create-managed-prefix-list create-nat-gateway create-network-acl create-network-acl-entry create-network-insights-access-scope create-network-insights-path create-network-interface create-network-interface-permission create-placement-group create-public-ipv4-pool create-replace-root-volume-task create-reserved-instances-listing create-restore-image-task create-route create-route-server create-route-server-endpoint create-route-server-peer create-route-table create-security-group create-snapshot create-snapshots create-spot-datafeed-subscription create-store-image-task create-subnet create-subnet-cidr-reservation create-tags create-traffic-mirror-filter create-traffic-mirror-filter-rule create-traffic-mirror-session create-traffic-mirror-target create-transit-gateway create-transit-gateway-connect create-transit-gateway-connect-peer create-transit-gateway-metering-policy create-transit-gateway-metering-policy-entry create-transit-gateway-multicast-domain create-transit-gateway-peering-attachment create-transit-gateway-policy-table create-transit-gateway-prefix-list-reference create-transit-gateway-route create-transit-gateway-route-table create-transit-gateway-route-table-announcement create-transit-gateway-vpc-attachment create-verified-access-endpoint create-verified-access-group create-verified-access-instance create-verified-access-trust-provider create-volume create-vpc create-vpc-block-public-access-exclusion create-vpc-encryption-control create-vpc-endpoint create-vpc-endpoint-connection-notification create-vpc-endpoint-service-configuration create-vpc-peering-connection create-vpn-concentrator create-vpn-connection create-vpn-connection-route create-vpn-gateway delete-capacity-manager-data-export delete-carrier-gateway delete-client-vpn-endpoint delete-client-vpn-route delete-coip-cidr delete-coip-pool delete-customer-gateway delete-dhcp-options delete-egress-only-internet-gateway delete-fleets delete-flow-logs delete-fpga-image delete-image-usage-report delete-instance-connect-endpoint delete-instance-event-window delete-internet-gateway delete-ipam delete-ipam-external-resource-verification-token delete-ipam-policy delete-ipam-pool delete-ipam-prefix-list-resolver delete-ipam-prefix-list-resolver-target delete-ipam-resource-discovery delete-ipam-scope delete-key-pair delete-launch-template delete-launch-template-versions delete-local-gateway-route delete-local-gateway-route-table delete-local-gateway-route-table-virtual-interface-group-association delete-local-gateway-route-table-vpc-association delete-local-gateway-virtual-interface delete-local-gateway-virtual-interface-group delete-managed-prefix-list delete-nat-gateway delete-network-acl delete-network-acl-entry delete-network-insights-access-scope delete-network-insights-access-scope-analysis delete-network-insights-analysis delete-network-insights-path delete-network-interface delete-network-interface-permission delete-placement-group delete-public-ipv4-pool delete-queued-reserved-instances delete-route delete-route-server delete-route-server-endpoint delete-route-server-peer delete-route-table delete-security-group delete-snapshot delete-spot-datafeed-subscription delete-subnet delete-subnet-cidr-reservation delete-tags delete-traffic-mirror-filter delete-traffic-mirror-filter-rule delete-traffic-mirror-session delete-traffic-mirror-target delete-transit-gateway delete-transit-gateway-connect delete-transit-gateway-connect-peer delete-transit-gateway-metering-policy delete-transit-gateway-metering-policy-entry delete-transit-gateway-multicast-domain delete-transit-gateway-peering-attachment delete-transit-gateway-policy-table delete-transit-gateway-prefix-list-reference delete-transit-gateway-route delete-transit-gateway-route-table delete-transit-gateway-route-table-announcement delete-transit-gateway-vpc-attachment delete-verified-access-endpoint delete-verified-access-group delete-verified-access-instance delete-verified-access-trust-provider delete-volume delete-vpc delete-vpc-block-public-access-exclusion delete-vpc-encryption-control delete-vpc-endpoint-connection-notifications delete-vpc-endpoint-service-configurations delete-vpc-endpoints delete-vpc-peering-connection delete-vpn-concentrator delete-vpn-connection delete-vpn-connection-route delete-vpn-gateway deprovision-byoip-cidr deprovision-ipam-byoasn deprovision-ipam-pool-cidr deprovision-public-ipv4-pool-cidr deregister-image deregister-instance-event-notification-attributes deregister-transit-gateway-multicast-group-members deregister-transit-gateway-multicast-group-sources describe-account-attributes describe-address-transfers describe-addresses describe-addresses-attribute describe-aggregate-id-format describe-availability-zones describe-aws-network-performance-metric-subscriptions describe-bundle-tasks describe-byoip-cidrs describe-capacity-block-extension-history describe-capacity-block-extension-offerings describe-capacity-block-offerings describe-capacity-block-status describe-capacity-blocks describe-capacity-manager-data-exports describe-capacity-reservation-billing-requests describe-capacity-reservation-fleets describe-capacity-reservation-topology describe-capacity-reservations describe-carrier-gateways describe-classic-link-instances describe-client-vpn-authorization-rules describe-client-vpn-connections describe-client-vpn-endpoints describe-client-vpn-routes describe-client-vpn-target-networks describe-coip-pools describe-conversion-tasks describe-customer-gateways describe-declarative-policies-reports describe-dhcp-options describe-egress-only-internet-gateways describe-elastic-gpus describe-export-image-tasks describe-export-tasks describe-fast-launch-images describe-fast-snapshot-restores describe-fleet-history describe-fleet-instances describe-fleets describe-flow-logs describe-fpga-image-attribute describe-fpga-images describe-host-reservation-offerings describe-host-reservations describe-hosts describe-iam-instance-profile-associations describe-id-format describe-identity-id-format describe-image-attribute describe-image-references describe-image-usage-report-entries describe-image-usage-reports describe-images describe-import-image-tasks describe-import-snapshot-tasks describe-instance-attribute describe-instance-connect-endpoints describe-instance-credit-specifications describe-instance-event-notification-attributes describe-instance-event-windows describe-instance-image-metadata describe-instance-sql-ha-history-states describe-instance-sql-ha-states describe-instance-status describe-instance-topology describe-instance-type-offerings describe-instance-types describe-instances describe-internet-gateways describe-ipam-byoasn describe-ipam-external-resource-verification-tokens describe-ipam-policies describe-ipam-pools describe-ipam-prefix-list-resolver-targets describe-ipam-prefix-list-resolvers describe-ipam-resource-discoveries describe-ipam-resource-discovery-associations describe-ipam-scopes describe-ipams describe-ipv6-pools describe-key-pairs describe-launch-template-versions describe-launch-templates describe-local-gateway-route-table-virtual-interface-group-associations describe-local-gateway-route-table-vpc-associations describe-local-gateway-route-tables describe-local-gateway-virtual-interface-groups describe-local-gateway-virtual-interfaces describe-local-gateways describe-locked-snapshots describe-mac-hosts describe-mac-modification-tasks describe-managed-prefix-lists describe-moving-addresses describe-nat-gateways describe-network-acls describe-network-insights-access-scope-analyses describe-network-insights-access-scopes describe-network-insights-analyses describe-network-insights-paths describe-network-interface-attribute describe-network-interface-permissions describe-network-interfaces describe-outpost-lags describe-placement-groups describe-prefix-lists describe-principal-id-format describe-public-ipv4-pools describe-regions describe-replace-root-volume-tasks describe-reserved-instances describe-reserved-instances-listings describe-reserved-instances-modifications describe-reserved-instances-offerings describe-route-server-endpoints describe-route-server-peers describe-route-servers describe-route-tables describe-scheduled-instance-availability describe-scheduled-instances describe-security-group-references describe-security-group-rules describe-security-group-vpc-associations describe-security-groups describe-service-link-virtual-interfaces describe-snapshot-attribute describe-snapshot-tier-status describe-snapshots describe-spot-datafeed-subscription describe-spot-fleet-instances describe-spot-fleet-request-history describe-spot-fleet-requests describe-spot-instance-requests describe-spot-price-history describe-stale-security-groups describe-store-image-tasks describe-subnets describe-tags describe-traffic-mirror-filter-rules describe-traffic-mirror-filters describe-traffic-mirror-sessions describe-traffic-mirror-targets describe-transit-gateway-attachments describe-transit-gateway-connect-peers describe-transit-gateway-connects describe-transit-gateway-metering-policies describe-transit-gateway-multicast-domains describe-transit-gateway-peering-attachments describe-transit-gateway-policy-tables describe-transit-gateway-route-table-announcements describe-transit-gateway-route-tables describe-transit-gateway-vpc-attachments describe-transit-gateways describe-trunk-interface-associations describe-verified-access-endpoints describe-verified-access-groups describe-verified-access-instance-logging-configurations describe-verified-access-instances describe-verified-access-trust-providers describe-volume-attribute describe-volume-status describe-volumes describe-volumes-modifications describe-vpc-attribute describe-vpc-block-public-access-exclusions describe-vpc-block-public-access-options describe-vpc-classic-link describe-vpc-classic-link-dns-support describe-vpc-encryption-controls describe-vpc-endpoint-associations describe-vpc-endpoint-connection-notifications describe-vpc-endpoint-connections describe-vpc-endpoint-service-configurations describe-vpc-endpoint-service-permissions describe-vpc-endpoint-services describe-vpc-endpoints describe-vpc-peering-connections describe-vpcs describe-vpn-concentrators describe-vpn-connections describe-vpn-gateways detach-classic-link-vpc detach-internet-gateway detach-network-interface detach-verified-access-trust-provider detach-volume detach-vpn-gateway disable-address-transfer disable-allowed-images-settings disable-aws-network-performance-metric-subscription disable-capacity-manager disable-ebs-encryption-by-default disable-fast-launch disable-fast-snapshot-restores disable-image disable-image-block-public-access disable-image-deprecation disable-image-deregistration-protection disable-instance-sql-ha-standby-detections disable-ipam-organization-admin-account disable-ipam-policy disable-route-server-propagation disable-serial-console-access disable-snapshot-block-public-access disable-transit-gateway-route-table-propagation disable-vgw-route-propagation disable-vpc-classic-link disable-vpc-classic-link-dns-support disassociate-address disassociate-capacity-reservation-billing-owner disassociate-client-vpn-target-network disassociate-enclave-certificate-iam-role disassociate-iam-instance-profile disassociate-instance-event-window disassociate-ipam-byoasn disassociate-ipam-resource-discovery disassociate-nat-gateway-address disassociate-route-server disassociate-route-table disassociate-security-group-vpc disassociate-subnet-cidr-block disassociate-transit-gateway-multicast-domain disassociate-transit-gateway-policy-table disassociate-transit-gateway-route-table disassociate-trunk-interface disassociate-vpc-cidr-block enable-address-transfer enable-allowed-images-settings enable-aws-network-performance-metric-subscription enable-capacity-manager enable-ebs-encryption-by-default enable-fast-launch enable-fast-snapshot-restores enable-image enable-image-block-public-access enable-image-deprecation enable-image-deregistration-protection enable-instance-sql-ha-standby-detections enable-ipam-organization-admin-account enable-ipam-policy enable-reachability-analyzer-organization-sharing enable-route-server-propagation enable-serial-console-access enable-snapshot-block-public-access enable-transit-gateway-route-table-propagation enable-vgw-route-propagation enable-volume-io enable-vpc-classic-link enable-vpc-classic-link-dns-support export-client-vpn-client-certificate-revocation-list export-client-vpn-client-configuration export-image export-transit-gateway-routes export-verified-access-instance-client-configuration get-active-vpn-tunnel-status get-allowed-images-settings get-associated-enclave-certificate-iam-roles get-associated-ipv6-pool-cidrs get-aws-network-performance-data get-capacity-manager-attributes get-capacity-manager-metric-data get-capacity-manager-metric-dimensions get-capacity-reservation-usage get-coip-pool-usage get-console-output get-console-screenshot get-declarative-policies-report-summary get-default-credit-specification get-ebs-default-kms-key-id get-ebs-encryption-by-default get-enabled-ipam-policy get-flow-logs-integration-template get-groups-for-capacity-reservation get-host-reservation-purchase-preview get-image-ancestry get-image-block-public-access-state get-instance-metadata-defaults get-instance-tpm-ek-pub get-instance-types-from-instance-requirements get-instance-uefi-data get-ipam-address-history get-ipam-discovered-accounts get-ipam-discovered-public-addresses get-ipam-discovered-resource-cidrs get-ipam-policy-allocation-rules get-ipam-policy-organization-targets get-ipam-pool-allocations get-ipam-pool-cidrs get-ipam-prefix-list-resolver-rules get-ipam-prefix-list-resolver-version-entries get-ipam-prefix-list-resolver-versions get-ipam-resource-cidrs get-launch-template-data get-managed-prefix-list-associations get-managed-prefix-list-entries get-network-insights-access-scope-analysis-findings get-network-insights-access-scope-content get-password-data get-reserved-instances-exchange-quote get-route-server-associations get-route-server-propagations get-route-server-routing-database get-security-groups-for-vpc get-serial-console-access-status get-snapshot-block-public-access-state get-spot-placement-scores get-subnet-cidr-reservations get-transit-gateway-attachment-propagations get-transit-gateway-metering-policy-entries get-transit-gateway-multicast-domain-associations get-transit-gateway-policy-table-associations get-transit-gateway-policy-table-entries get-transit-gateway-prefix-list-references get-transit-gateway-route-table-associations get-transit-gateway-route-table-propagations get-verified-access-endpoint-policy get-verified-access-endpoint-targets get-verified-access-group-policy get-vpc-resources-blocking-encryption-enforcement get-vpn-connection-device-sample-configuration get-vpn-connection-device-types get-vpn-tunnel-replacement-status import-client-vpn-client-certificate-revocation-list import-image import-instance import-key-pair import-snapshot import-volume list-images-in-recycle-bin list-snapshots-in-recycle-bin list-volumes-in-recycle-bin lock-snapshot modify-address-attribute modify-availability-zone-group modify-capacity-reservation modify-capacity-reservation-fleet modify-client-vpn-endpoint modify-default-credit-specification modify-ebs-default-kms-key-id modify-fleet modify-fpga-image-attribute modify-hosts modify-id-format modify-identity-id-format modify-image-attribute modify-instance-attribute modify-instance-capacity-reservation-attributes modify-instance-connect-endpoint modify-instance-cpu-options modify-instance-credit-specification modify-instance-event-start-time modify-instance-event-window modify-instance-maintenance-options modify-instance-metadata-defaults modify-instance-metadata-options modify-instance-network-performance-options modify-instance-placement modify-ipam modify-ipam-policy-allocation-rules modify-ipam-pool modify-ipam-prefix-list-resolver modify-ipam-prefix-list-resolver-target modify-ipam-resource-cidr modify-ipam-resource-discovery modify-ipam-scope modify-launch-template modify-local-gateway-route modify-managed-prefix-list modify-network-interface-attribute modify-private-dns-name-options modify-public-ip-dns-name-options modify-reserved-instances modify-route-server modify-security-group-rules modify-snapshot-attribute modify-snapshot-tier modify-spot-fleet-request modify-subnet-attribute modify-traffic-mirror-filter-network-services modify-traffic-mirror-filter-rule modify-traffic-mirror-session modify-transit-gateway modify-transit-gateway-metering-policy modify-transit-gateway-prefix-list-reference modify-transit-gateway-vpc-attachment modify-verified-access-endpoint modify-verified-access-endpoint-policy modify-verified-access-group modify-verified-access-group-policy modify-verified-access-instance modify-verified-access-instance-logging-configuration modify-verified-access-trust-provider modify-volume modify-volume-attribute modify-vpc-attribute modify-vpc-block-public-access-exclusion modify-vpc-block-public-access-options modify-vpc-encryption-control modify-vpc-endpoint modify-vpc-endpoint-connection-notification modify-vpc-endpoint-service-configuration modify-vpc-endpoint-service-payer-responsibility modify-vpc-endpoint-service-permissions modify-vpc-peering-connection-options modify-vpc-tenancy modify-vpn-connection modify-vpn-connection-options modify-vpn-tunnel-certificate modify-vpn-tunnel-options monitor-instances move-address-to-vpc move-byoip-cidr-to-ipam move-capacity-reservation-instances provision-byoip-cidr provision-ipam-byoasn provision-ipam-pool-cidr provision-public-ipv4-pool-cidr purchase-capacity-block purchase-capacity-block-extension purchase-host-reservation purchase-reserved-instances-offering purchase-scheduled-instances reboot-instances register-image register-instance-event-notification-attributes register-transit-gateway-multicast-group-members register-transit-gateway-multicast-group-sources reject-capacity-reservation-billing-ownership reject-transit-gateway-multicast-domain-associations reject-transit-gateway-peering-attachment reject-transit-gateway-vpc-attachment reject-vpc-endpoint-connections reject-vpc-peering-connection release-address release-hosts release-ipam-pool-allocation replace-iam-instance-profile-association replace-image-criteria-in-allowed-images-settings replace-network-acl-association replace-network-acl-entry replace-route replace-route-table-association replace-transit-gateway-route replace-vpn-tunnel report-instance-status request-spot-fleet request-spot-instances reset-address-attribute reset-ebs-default-kms-key-id reset-fpga-image-attribute reset-image-attribute reset-instance-attribute reset-network-interface-attribute reset-snapshot-attribute restore-address-to-classic restore-image-from-recycle-bin restore-managed-prefix-list-version restore-snapshot-from-recycle-bin restore-snapshot-tier restore-volume-from-recycle-bin revoke-client-vpn-ingress revoke-security-group-egress revoke-security-group-ingress run-instances run-scheduled-instances search-local-gateway-routes search-transit-gateway-multicast-groups search-transit-gateway-routes send-diagnostic-interrupt start-declarative-policies-report start-instances start-network-insights-access-scope-analysis start-network-insights-analysis start-vpc-endpoint-service-private-dns-verification stop-instances terminate-client-vpn-connections terminate-instances unassign-ipv6-addresses unassign-private-ip-addresses unassign-private-nat-gateway-address unlock-snapshot unmonitor-instances update-capacity-manager-organizations-access update-interruptible-capacity-reservation-allocation update-security-group-rule-descriptions-egress update-security-group-rule-descriptions-ingress withdraw-byoip-cidr",
  "elbv2": "add-listener-certificates add-tags add-trust-store-revocations create-listener create-load-balancer create-rule create-target-group create-trust-store delete-listener delete-load-balancer delete-rule delete-shared-trust-store-association delete-target-group delete-trust-store deregister-targets describe-account-limits describe-capacity-reservation describe-listener-attributes describe-listener-certificates describe-listeners describe-load-balancer-attributes describe-load-balancers describe-rules describe-ssl-policies describe-tags describe-target-group-attributes describe-target-groups describe-target-health describe-trust-store-associations describe-trust-store-revocations describe-trust-stores get-resource-policy get-trust-store-ca-certificates-bundle get-trust-store-revocation-content modify-capacity-reservation modify-ip-pools modify-listener modify-listener-attributes modify-load-balancer-attributes modify-rule modify-target-group modify-target-group-attributes modify-trust-store register-targets remove-listener-certificates remove-tags remove-trust-store-revocations set-ip-address-type set-rule-priorities set-security-groups set-subnets",
  "autoscaling": "attach-instances attach-load-balancer-target-groups attach-load-balancers attach-traffic-sources batch-delete-scheduled-action batch-put-scheduled-update-group-action cancel-instance-refresh complete-lifecycle-action create-auto-scaling-group create-launch-configuration create-or-update-tags delete-auto-scaling-group delete-launch-configuration delete-lifecycle-hook delete-notification-configuration delete-policy delete-scheduled-action delete-tags delete-warm-pool describe-account-limits describe-adjustment-types describe-auto-scaling-groups describe-auto-scaling-instances describe-auto-scaling-notification-types describe-instance-refreshes describe-launch-configurations describe-lifecycle-hook-types describe-lifecycle-hooks describe-load-balancer-target-groups describe-load-balancers describe-metric-collection-types describe-notification-configurations describe-policies describe-scaling-activities describe-scaling-process-types describe-scheduled-actions describe-tags describe-termination-policy-types describe-traffic-sources describe-warm-pool detach-instances detach-load-balancer-target-groups detach-load-balancers detach-traffic-sources disable-metrics-collection enable-metrics-collection enter-standby execute-policy exit-standby get-predictive-scaling-forecast launch-instances put-lifecycle-hook put-notification-configuration put-scaling-policy put-scheduled-update-group-action put-warm-pool record-lifecycle-action-heartbeat resume-processes rollback-instance-refresh set-desired-capacity set-instance-health set-instance-protection start-instance-refresh suspend-processes terminate-instance-in-auto-scaling-group update-auto-scaling-group",
  "cloudwatch": "delete-alarms delete-anomaly-detector delete-dashboards delete-insight-rules delete-metric-stream describe-alarm-contributors describe-alarm-history describe-alarms describe-alarms-for-metric describe-anomaly-detectors describe-insight-rules disable-alarm-actions disable-insight-rules enable-alarm-actions enable-insight-rules get-dashboard get-insight-rule-report get-metric-data get-metric-statistics get-metric-stream get-metric-widget-image list-dashboards list-managed-insight-rules list-metric-streams list-metrics list-tags-for-resource put-anomaly-detector put-composite-alarm put-dashboard put-insight-rule put-managed-insight-rules put-metric-alarm put-metric-data put-metric-stream set-alarm-state start-metric-streams stop-metric-streams tag-resource untag-resource",
  "lambda": "add-layer-version-permission add-permission checkpoint-durable-execution create-alias create-capacity-provider create-code-signing-config create-event-source-mapping create-function create-function-url-config delete-alias delete-capacity-provider delete-code-signing-config delete-event-source-mapping delete-function delete-function-code-signing-config delete-function-concurrency delete-function-event-invoke-config delete-function-url-config delete-layer-version delete-provisioned-concurrency-config get-account-settings get-alias get-capacity-provider get-code-signing-config get-durable-execution get-durable-execution-history get-durable-execution-state get-event-source-mapping get-function get-function-code-signing-config get-function-concurrency get-function-configuration get-function-event-invoke-config get-function-recursion-config get-function-scaling-config get-function-url-config get-layer-version get-layer-version-by-arn get-layer-version-policy get-policy get-provisioned-concurrency-config get-runtime-management-config invoke invoke-async invoke-with-response-stream list-aliases list-capacity-providers list-code-signing-configs list-durable-executions-by-function list-event-source-mappings list-function-event-invoke-configs list-function-url-configs list-function-versions-by-capacity-provider list-functions list-functions-by-code-signing-config list-layer-versions list-layers list-provisioned-concurrency-configs list-tags list-versions-by-function publish-layer-version publish-version put-function-code-signing-config put-function-concurrency put-function-event-invoke-config put-function-recursion-config put-function-scaling-config put-provisioned-concurrency-config put-runtime-management-config remove-layer-version-permission remove-permission send-durable-execution-callback-failure send-durable-execution-callback-heartbeat send-durable-execution-callback-success stop-durable-execution tag-resource untag-resource update-alias update-capacity-provider update-code-signing-config update-event-source-mapping update-function-code update-function-configuration update-function-event-invoke-config update-function-url-config",
  "logs": "associate-kms-key associate-source-to-s3-table-integration cancel-export-task cancel-import-task create-delivery create-export-task create-import-task create-log-anomaly-detector create-log-group create-log-stream create-scheduled-query delete-account-policy delete-data-protection-policy delete-delivery delete-delivery-destination delete-delivery-destination-policy delete-delivery-source delete-destination delete-index-policy delete-integration delete-log-anomaly-detector delete-log-group delete-log-stream delete-metric-filter delete-query-definition delete-resource-policy delete-retention-policy delete-scheduled-query delete-subscription-filter delete-transformer describe-account-policies describe-configuration-templates describe-deliveries describe-delivery-destinations describe-delivery-sources describe-destinations describe-export-tasks describe-field-indexes describe-import-task-batches describe-import-tasks describe-index-policies describe-log-groups describe-log-streams describe-metric-filters describe-queries describe-query-definitions describe-resource-policies describe-subscription-filters disassociate-kms-key disassociate-source-from-s3-table-integration filter-log-events get-data-protection-policy get-delivery get-delivery-destination get-delivery-destination-policy get-delivery-source get-integration get-log-anomaly-detector get-log-events get-log-fields get-log-group-fields get-log-object get-log-record get-query-results get-scheduled-query get-scheduled-query-history get-transformer list-aggregate-log-group-summaries list-anomalies list-integrations list-log-anomaly-detectors list-log-groups list-log-groups-for-query list-scheduled-queries list-sources-for-s3-table-integration list-tags-for-resource list-tags-log-group put-account-policy put-data-protection-policy put-delivery-destination put-delivery-destination-policy put-delivery-source put-destination put-destination-policy put-index-policy put-integration put-log-events put-log-group-deletion-protection put-metric-filter put-query-definition put-resource-policy put-retention-policy put-subscription-filter put-transformer start-live-tail start-query stop-query tag-log-group tag-resource test-metric-filter test-transformer untag-log-group untag-resource update-anomaly update-delivery-configuration update-log-anomaly-detector update-scheduled-query",
  "rds": "add-role-to-db-cluster add-role-to-db-instance add-source-identifier-to-subscription add-tags-to-resource apply-pending-maintenance-action authorize-db-security-group-ingress backtrack-db-cluster cancel-export-task copy-db-cluster-parameter-group copy-db-cluster-snapshot copy-db-parameter-group copy-db-snapshot copy-option-group create-blue-green-deployment create-custom-db-engine-version create-db-cluster create-db-cluster-endpoint create-db-cluster-parameter-group create-db-cluster-snapshot create-db-instance create-db-instance-read-replica create-db-parameter-group create-db-proxy create-db-proxy-endpoint create-db-security-group create-db-shard-group create-db-snapshot create-db-subnet-group create-event-subscription create-global-cluster create-integration create-option-group create-tenant-database delete-blue-green-deployment delete-custom-db-engine-version delete-db-cluster delete-db-cluster-automated-backup delete-db-cluster-endpoint delete-db-cluster-parameter-group delete-db-cluster-snapshot delete-db-instance delete-db-instance-automated-backup delete-db-parameter-group delete-db-proxy delete-db-proxy-endpoint delete-db-security-group delete-db-shard-group delete-db-snapshot delete-db-subnet-group delete-event-subscription delete-global-cluster delete-integration delete-option-group delete-tenant-database deregister-db-proxy-targets describe-account-attributes describe-blue-green-deployments describe-certificates describe-db-cluster-automated-backups describe-db-cluster-backtracks describe-db-cluster-endpoints describe-db-cluster-parameter-groups describe-db-cluster-parameters describe-db-cluster-snapshot-attributes describe-db-cluster-snapshots describe-db-clusters describe-db-engine-versions describe-db-instance-automated-backups describe-db-instances describe-db-log-files describe-db-major-engine-versions describe-db-parameter-groups describe-db-parameters describe-db-proxies describe-db-proxy-endpoints describe-db-proxy-target-groups describe-db-proxy-targets describe-db-recommendations describe-db-security-groups describe-db-shard-groups describe-db-snapshot-attributes describe-db-snapshot-tenant-databases describe-db-snapshots describe-db-subnet-groups describe-engine-default-cluster-parameters describe-engine-default-parameters describe-event-categories describe-event-subscriptions describe-events describe-export-tasks describe-global-clusters describe-integrations describe-option-group-options describe-option-groups describe-orderable-db-instance-options describe-pending-maintenance-actions describe-reserved-db-instances describe-reserved-db-instances-offerings describe-source-regions describe-tenant-databases describe-valid-db-instance-modifications disable-http-endpoint download-db-log-file-portion enable-http-endpoint failover-db-cluster failover-global-cluster list-tags-for-resource modify-activity-stream modify-certificates modify-current-db-cluster-capacity modify-custom-db-engine-version modify-db-cluster modify-db-cluster-endpoint modify-db-cluster-parameter-group modify-db-cluster-snapshot-attribute modify-db-instance modify-db-parameter-group modify-db-proxy modify-db-proxy-endpoint modify-db-proxy-target-group modify-db-recommendation modify-db-shard-group modify-db-snapshot modify-db-snapshot-attribute modify-db-subnet-group modify-event-subscription modify-global-cluster modify-integration modify-option-group modify-tenant-database promote-read-replica promote-read-replica-db-cluster purchase-reserved-db-instances-offering reboot-db-cluster reboot-db-instance reboot-db-shard-group register-db-proxy-targets remove-from-global-cluster remove-role-from-db-cluster remove-role-from-db-instance remove-source-identifier-from-subscription remove-tags-from-resource reset-db-cluster-parameter-group reset-db-parameter-group restore-db-cluster-from-s3 restore-db-cluster-from-snapshot restore-db-cluster-to-point-in-time restore-db-instance-from-db-snapshot restore-db-instance-from-s3 restore-db-instance-to-point-in-time revoke-db-security-group-ingress start-activity-stream start-db-cluster start-db-instance start-db-instance-automated-backups-replication start-export-task stop-activity-stream stop-db-cluster stop-db-instance stop-db-instance-automated-backups-replication switchover-blue-green-deployment switchover-global-cluster switchover-read-replica",
  "sts": "assume-role assume-role-with-saml assume-role-with-web-identity assume-root decode-authorization-message get-access-key-info get-caller-identity get-delegated-access-token get-federation-token get-session-token get-web-identity-token",
  "s3": "ls website cp mv rm sync mb rb presign"
 },
 "filters": {
  "describe-instances": "affinity architecture availability-zone availability-zone-id block-device-mapping.attach-time block-device-mapping.delete-on-termination block-device-mapping.device-name block-device-mapping.status block-device-mapping.volume-id boot-mode capacity-reservation-id capacity-reservation-specification.capacity-reservation-preference capacity-reservation-specification.capacity-reservation-target.capacity-reservation-id capacity-reservation-specification.capacity-reservation-target.capacity-reservation-resource-group-arn client-token current-instance-boot-mode dns-name ebs-optimized ena-support enclave-options.enabled hibernation-options.configured host-id hypervisor iam-instance-profile.arn iam-instance-profile.id image-id instance-id instance-lifecycle instance-state-code instance-state-name instance-type instance.group-id instance.group-name ip-address ipv6-address kernel-id key-name launch-index launch-time maintenance-options.auto-recovery metadata-options.http-endpoint metadata-options.http-protocol-ipv4 metadata-options.http-protocol-ipv6 metadata-options.http-put-response-hop-limit metadata-options.http-tokens metadata-options.instance-metadata-tags metadata-options.state monitoring-state network-interface.addresses.association.allocation-id network-interface.addresses.association.association-id network-interface.addresses.association.carrier-ip network-interface.addresses.association.customer-owned-ip network-interface.addresses.association.ip-owner-id network-interface.addresses.association.public-dns-name network-interface.addresses.association.public-ip network-interface.addresses.primary network-interface.addresses.private-dns-name network-interface.addresses.private-ip-address network-interface.association.allocation-id network-interface.association.association-id network-interface.association.carrier-ip network-interface.association.customer-owned-ip network-interface.association.ip-owner-id network-interface.association.public-dns-name network-interface.association.public-ip network-interface.attachment.attach-time network-interface.attachment.attachment-id network-interface.attachment.delete-on-termination network-interface.attachment.device-index network-interface.attachment.instance-id network-interface.attachment.instance-owner-id network-interface.attachment.network-card-index network-interface.attachment.status network-interface.availability-zone network-interface.deny-all-igw-traffic network-interface.description network-interface.group-id network-interface.group-name network-interface.ipv4-prefixes.ipv4-prefix network-interface.ipv6-address network-interface.ipv6-addresses.ipv6-address network-interface.ipv6-addresses.is-primary-ipv6 network-interface.ipv6-native network-interface.ipv6-prefixes.ipv6-prefix network-interface.mac-address network-interface.network-interface-id network-interface.operator.managed network-interface.operator.principal network-interface.outpost-arn network-interface.owner-id network-interface.private-dns-name network-interface.private-ip-address network-interface.public-dns-name network-interface.requester-id network-interface.requester-managed network-interface.status network-interface.source-dest-check network-interface.subnet-id network-interface.tag-key network-interface.tag-value network-interface.vpc-id network-performance-options.bandwidth-weighting operator.managed operator.principal outpost-arn owner-id placement-group-name placement-partition-number platform platform-details private-dns-name private-dns-name-options.enable-resource-name-dns-a-record private-dns-name-options.enable-resource-name-dns-aaaa-record private-dns-name-options.hostname-type private-ip-address product-code product-code.type ramdisk-id reason requester-id reservation-id root-device-name root-device-type source-dest-check spot-instance-request-id state-reason-code state-reason-message subnet-id tag-key tenancy tpm-support usage-operation usage-operation-update-time virtualization-type vpc-id",
  "describe-security-groups": "description egress.ip-permission.cidr egress.ip-permission.from-port egress.ip-permission.group-id egress.ip-permission.group-name egress.ip-permission.ipv6-cidr egress.ip-permission.prefix-list-id egress.ip-permission.protocol egress.ip-permission.to-port egress.ip-permission.user-id group-id group-name ip-permission.cidr ip-permission.from-port ip-permission.group-id ip-permission.group-name ip-permission.ipv6-cidr ip-permission.prefix-list-id ip-permission.protocol ip-permission.to-port ip-permission.user-id owner-id tag tag-key vpc-id",
  "describe-vpcs": "cidr cidr-block-association.cidr-block cidr-block-association.association-id cidr-block-association.state dhcp-options-id ipv6-cidr-block-association.ipv6-cidr-block ipv6-cidr-block-association.ipv6-pool ipv6-cidr-block-association.association-id ipv6-cidr-block-association.state is-default owner-id state tag tag-key vpc-id",
  "describe-subnets": "availability-zone availability-zone-id available-ip-address-count cidr-block customer-owned-ipv4-pool default-for-az enable-dns64 enable-lni-at-device-index ipv6-cidr-block-association.ipv6-cidr-block ipv6-cidr-block-association.association-id ipv6-cidr-block-association.state ipv6-native map-customer-owned-ip-on-launch map-public-ip-on-launch outpost-arn owner-id private-dns-name-options-on-launch.hostname-type private-dns-name-options-on-launch.enable-resource-name-dns-a-record private-dns-name-options-on-launch.enable-resource-name-dns-aaaa-record state subnet-arn subnet-id tag tag-key vpc-id",
  "describe-internet-gateways": "attachment.state attachment.vpc-id internet-gateway-id owner-id tag tag-key",
  "describe-route-tables": "association.gateway-id association.route-table-association-id association.route-table-id association.subnet-id association.main owner-id route-table-id route.destination-cidr-block route.destination-ipv6-cidr-block route.destination-prefix-list-id route.egress-only-internet-gateway-id route.gateway-id route.instance-id route.nat-gateway-id route.transit-gateway-id route.origin route.state route.vpc-peering-connection-id tag tag-key vpc-id",
  "describe-images": "architecture block-device-mapping.delete-on-termination block-device-mapping.device-name block-device-mapping.snapshot-id block-device-mapping.volume-size block-device-mapping.volume-type block-device-mapping.encrypted creation-date description ena-support free-tier-eligible hypervisor image-allowed image-id image-type is-public kernel-id manifest-location name owner-alias owner-id platform product-code product-code.type ramdisk-id root-device-name root-device-type source-image-id source-image-region source-instance-id state state-reason-code state-reason-message sriov-net-support tag-key virtualization-type"
 }
};
