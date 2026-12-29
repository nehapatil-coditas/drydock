// "Break something" in the sandbox. Each fault is a hidden command, so undo, reset and resume work as for any other line.
import { COMMANDS } from '../sim/util.js';
import { reconcile, tryService } from '../sim/k8s.js';

const web = (w) => w.http('http://localhost/')?.code === 200;
const shop = (w) => {
  const d = Object.values(w.k8s.objs).find((o) => o.kind === 'Deployment' && o.metadata.name === 'shop');
  const s = Object.values(w.k8s.objs).find((o) => o.kind === 'Service' && o.metadata.name === 'shop');
  if (!d || !s || !d.spec.replicas) return false;
  const pods = w.k8s.pods.filter((p) => p.deploy === 'shop');
  return pods.length === d.spec.replicas && pods.every((p) => p.ready) && tryService(w, s).every((r) => r.ok);
};
const SHOP = 'kubectl delete deploy/shop; kubectl delete svc/shop; kubectl create deployment shop --image=nginx:1.27 --replicas=3; kubectl expose deployment shop --port=80; ';
const WEB = "sudo sed -i 's/listen .*/listen 80;/' /etc/nginx/nginx.conf; sudo chmod 644 /var/www/html/index.html; sudo systemctl restart nginx; ";
const WEBGOAL = '`curl http://localhost` answers with the page';
const SHOPGOAL = 'All shop Pods are ready and the shop Service answers';

export const BREAKS = [
  { view: 'linux', text: 'The website on this server is down.', goal: WEBGOAL, check: web, hint: 'Is the service running? Ask `systemctl status nginx`.', make: `${WEB}sudo systemctl stop nginx`, fix: ['sudo systemctl start nginx'] },
  { view: 'linux', text: 'Nginx says it is running, but `curl http://localhost` is refused.', goal: WEBGOAL, check: web, hint: 'Compare the port in `ss -ltnp` with the one the visitors use.', make: `${WEB}sudo sed -i 's/listen 80/listen 8081/' /etc/nginx/nginx.conf; sudo systemctl restart nginx`, fix: ["sudo sed -i 's/8081/80/' /etc/nginx/nginx.conf", 'sudo systemctl restart nginx'] },
  { view: 'linux', text: 'The disk is almost full, and it was fine an hour ago.', goal: 'Less than half of the disk is in use', check: (w) => w.used() < w.disk.total / 2, hint: 'Follow the biggest directory: `sudo du -sh /var/*`, then look inside it.', make: 'FILL', fix: ['sudo rm /var/log/debug.log'] },
  { view: 'kubernetes', text: 'The new release of shop never finishes rolling out.', goal: SHOPGOAL, check: shop, hint: 'Look at the image in `kubectl get pods` and `kubectl describe pod`. You can also roll back.', make: `${SHOP}kubectl set image deploy/shop nginx=nginx:1.72`, fix: ['kubectl rollout undo deploy/shop'] },
  { view: 'kubernetes', text: 'Every shop Pod is healthy, and the shop still does not answer.', goal: SHOPGOAL, check: shop, hint: 'Which Pods does the Service select? Compare `kubectl describe svc shop` with `kubectl get pods --show-labels`.', make: `${SHOP}kubectl patch svc shop -p '{"spec":{"selector":{"app":"shpo"}}}'`, fix: ["kubectl patch svc shop -p '{\"spec\":{\"selector\":{\"app\":\"shop\"}}}'"] },
  { view: 'kubernetes', text: 'The shop is gone from the cluster. Nobody deleted it, they say.', goal: SHOPGOAL, check: shop, hint: 'Compare the wanted and the running replicas: `kubectl get deploy`.', make: `${SHOP}kubectl scale deploy/shop --replicas=0`, fix: ['kubectl scale deploy/shop --replicas=3'] },
];

COMMANDS['drydock-break'] = ({ w, args }) => {
  const b = /^\d$/.test(args[0] ?? '') ? BREAKS[Number(args[0])] : null;
  if (!b) return { err: 'drydock-break: unknown fault', code: 1 };
  if (b.make === 'FILL') w.fs.nodes['/var/log/debug.log'] = { t: 'f', m: 0o644, o: 'root', c: 'DEBUG retrying\n', s: Math.round((w.disk.total - w.used()) * 0.95) };
  else for (const line of b.make.split('; ')) { w.runScript(line); reconcile(w); } // each step settles, so the rollout has a history
  w.broken = Number(args[0]);
  return '';
};
