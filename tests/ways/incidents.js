// Other good fixes for the incidents, and fixes that must not count.
import { byId } from '../../public/js/labs/index.js';

const M = '/home/dev/manifests';
const REPO = '/home/dev/cart';
const solve = (id, re) => byId(id).solve.find((a) => a.edit && re.test(a.edit)).content;
const ratio = (by) => `sum by (${by}) (rate(http_requests_total{service="checkout",status="500"}[5m])) / sum by (${by}) (rate(http_requests_total{service="checkout"}[5m]))`;
const ask = (q) => `promtool query instant http://localhost:9090 '${q}'`;

const FILES = 'arn:aws:s3:::drydock-shop-files';
const policy = (...st) => ['/home/dev/cloud/p.json', JSON.stringify({ Version: '2012-10-17', Statement: st.map(([Effect, Resource]) => ({ Effect, Principal: '*', Action: 's3:GetObject', Resource })) })];
const PUT = 'aws s3api put-bucket-policy --bucket drydock-shop-files --policy file://p.json';
const ROUTE = 'aws ec2 create-route --route-table-id rtb-0a11 --destination-cidr-block 0.0.0.0/0 --gateway-id igw-0e55';
const ports = (id, port, from) => `--group-id ${id} --ip-permissions 'IpProtocol=tcp,FromPort=${port},ToPort=${port},${from}'`;
const WORLD = 'IpRanges=[{CidrIp=0.0.0.0/0}]';
const CLOSE = [`aws ec2 revoke-security-group-ingress ${ports('sg-0aeb', 22, WORLD)}`, `aws ec2 revoke-security-group-ingress ${ports('sg-0db5', 5432, WORLD)}`];

export default [
  ['inc-aws-bucket', 0, [policy(['Allow', `${FILES}/public/logo.svg`]), PUT]],
  ['inc-aws-bucket', 0, ["aws s3api get-bucket-policy --bucket drydock-shop-files --query Policy --output text > p.json", "sed -i 's#files/\\*#files/public/*#' p.json", PUT]],
  ['inc-aws-bucket', 0, ['aws s3api delete-bucket-policy --bucket drydock-shop-files'], false],
  ['inc-aws-bucket', 0, [policy(['Allow', `${FILES}/*`], ['Deny', `${FILES}/invoices/*`]), PUT], false], // locks the shop out too
  ['inc-aws-network', 0, [ROUTE, `aws ec2 authorize-security-group-ingress ${ports('sg-0aeb', 80, WORLD)}`, `aws ec2 authorize-security-group-ingress ${ports('sg-0db5', 5432, 'UserIdGroupPairs=[{GroupId=sg-0aeb}]')}`, ...CLOSE]],
  ['inc-aws-network', 0, [ROUTE, 'aws ec2 authorize-security-group-ingress --group-id sg-0aeb --protocol tcp --port 80 --cidr 0.0.0.0/0'], false],
  ['inc-aws-network', 0, [ROUTE, ...CLOSE], false],
  ['inc-port', 0, ['sudo systemctl stop apache2', 'sudo systemctl disable apache2', 'sudo systemctl restart nginx']],
  ['inc-port', 0, ['sudo systemctl disable apache2', 'sudo systemctl stop apache2', 'sudo systemctl enable --now nginx']],
  ['inc-port', 0, ['sudo systemctl stop apache2', 'sudo systemctl start nginx'], false],
  ['inc-port', 0, ['sudo pkill apache2', 'sudo systemctl start nginx'], false],
  ['inc-disk', 0, ['sudo systemctl stop orders', "sudo sed -i 's/^log_level=.*/log_level=warn/' /etc/orders/orders.conf", 'sudo systemctl start orders']],
  ['inc-disk', 0, ["sudo sed -i 's/debug/info/' /etc/orders/orders.conf"], false],
  ['inc-502', 0, ["sudo sed -i 's/3000/3100/g' /etc/nginx/nginx.conf", 'sudo systemctl restart nginx']],
  ['inc-502', 0, ["sudo sed -i 's/3000/3100/' /etc/nginx/nginx.conf", 'sudo nginx -s reload']],
  ['inc-502', 0, ["sudo sed -i 's/3000/3100/' /etc/nginx/nginx.conf"], false],
  ['inc-502', 0, ["sudo sed -i 's/3100/3000/' /etc/shop/shop.env", 'sudo systemctl restart shop'], false],
  ['inc-forcepush', 0, ['git pull --no-rebase', 'git push']],
  ['inc-forcepush', 0, ['git fetch', 'git rebase origin/main', 'git push']],
  ['inc-forcepush', 0, ['git pull --rebase', 'git push origin main']],
  ['inc-forcepush', 0, ['git push --force'], false],
  ['inc-compose', 0, ["sed -i 's/localhost/db/' compose.yaml", "sed -i 's/127.0.0.1/0.0.0.0/' app/server.js", 'docker compose build', 'docker compose up -d']],
  ['inc-compose', 0, ["sed -i 's/@localhost/@db/' compose.yaml", "sed -i 's/127.0.0.1/0.0.0.0/' app/server.js", 'docker compose down', 'docker compose up -d --build']],
  ['inc-compose', 0, ["sed -i 's/@localhost/@db/' compose.yaml", 'docker compose up -d'], false],
  ['inc-oom', 0, ['kubectl set resources deployment catalog --limits=memory=512Mi']],
  ['inc-oom', 0, [`kubectl patch deployment catalog --type=json -p '[{"op":"replace","path":"/spec/template/spec/containers/0/resources/limits/memory","value":"512Mi"}]'`]],
  ['inc-oom', 0, ['kubectl set resources deployment catalog --limits=memory=8Gi'], false],
  ['inc-endpoints', 0, ['kubectl set selector svc web app=storefront']],
  ['inc-endpoints', 0, [`kubectl patch service web --type=merge -p '{"spec":{"selector":{"app":"storefront"}}}'`]],
  ['inc-endpoints', 0, ['kubectl delete svc web', 'kubectl expose deployment web --port=80 --target-port=8080']],
  ['inc-endpoints', 0, ['kubectl get svc web -o yaml > web-svc.yaml', "sed -i 's/app: web/app: storefront/' web-svc.yaml", 'kubectl apply -f web-svc.yaml']],
  ['inc-endpoints', 0, ['kubectl rollout restart deployment web'], false],
  ['inc-pending', 0, ['kubectl uncordon node-b', 'kubectl get pods']],
  ['inc-pending', 0, ['kubectl set resources deploy/web --requests=cpu=250m'], false],
  ['inc-pending', 0, ['kubectl scale deploy web --replicas=4'], false],
  ['inc-probe', 0, [`kubectl patch deploy reports -p '{"spec":{"template":{"spec":{"containers":[{"name":"reports","livenessProbe":{"initialDelaySeconds":60}}]}}}}'`, 'sleep 120']],
  ['inc-probe', 0, [{ edit: `${M}/reports.yaml`, content: solve('inc-probe', /reports/).replace(/ {10}startupProbe:[\s\S]*?(?= {10}livenessProbe)/, '').replace('failureThreshold: 3', 'failureThreshold: 3\n            initialDelaySeconds: 60') }, 'kubectl apply -f reports.yaml', 'sleep 120']],
  ['inc-probe', 0, [{ edit: `${M}/reports.yaml`, content: solve('inc-probe', /reports/).replace(/ {10}startupProbe:[\s\S]*?(?= {10}livenessProbe)/, '').replace('failureThreshold: 3', 'failureThreshold: 20') }, 'kubectl apply -f reports.yaml', 'sleep 120']],
  ['inc-probe', 0, ['kubectl rollout restart deploy/reports', 'sleep 120'], false],
  ['inc-pipeline', 0, ["sed -i 's/discont/discount/' src/cart.js", 'echo practice | gh secret set REGISTRY_TOKEN', { edit: `${REPO}/.github/workflows/release.yml`, content: solve('inc-pipeline', /release/) }, 'git add .', 'git commit -m "Fix the release"', 'git push origin main', 'gh run watch']],
  ['inc-pipeline', 0, ["sed -i 's/discont/discount/' src/cart.js", 'git commit -am "Fix the typo"', 'git push'], false],
  ['inc-drift', 0, ['terraform force-unlock -force 9f2c61d0-ci', 'terraform apply -auto-approve']],
  ['inc-drift', 0, ['terraform force-unlock 9f2c61d0-ci', 'terraform plan -out fix', 'terraform apply fix']],
  ['inc-drift', 0, ["aws ec2 revoke-security-group-ingress --group-id $(aws ec2 describe-security-groups --query 'SecurityGroups[0].GroupId' --output text) --protocol tcp --port 22 --cidr 0.0.0.0/0", 'terraform force-unlock 9f2c61d0-ci', 'terraform plan']],
  ['inc-drift', 0, ['terraform force-unlock 9f2c61d0-ci'], false],
  ['inc-release', 0, [ask(ratio('version')), 'kubectl set image deploy/checkout checkout=shop/checkout:7.1', 'kubectl rollout status deploy/checkout']],
  ['inc-release', 0, [ask(ratio('service, version')), 'kubectl rollout undo deployment checkout --to-revision=1', 'kubectl get pods']],
  ['inc-release', 0, [`curl -sG localhost:9090/api/v1/query --data-urlencode 'query=${ratio('version')}'`, 'kubectl rollout undo deploy/checkout', 'kubectl get pods']],
  ['inc-release', 0, ['kubectl rollout undo deploy/checkout'], false],
];
