// Typical mistakes, made on every line of a Kubernetes file. The real kubectl's answer to each one is in fixtures/kubectl.json.
const base = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  labels:
    app: web
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - name: web
        image: shop/web:1.0
        env:
          - name: A
            value: "1"
          - name: B
            value: x
        ports:
        - containerPort: 8080
      restartPolicy: Always
`;
const rows = base.trimEnd().split('\n');
const HOW = {
  in1: (l) => ` ${l}`,
  in2: (l) => `  ${l}`,
  out1: (l) => l.replace(/^ /, ''),
  out2: (l) => l.replace(/^  /, ''),
  nocolon: (l) => l.replace(':', ''),
  nospace: (l) => l.replace(': ', ':'),
  nodash: (l) => l.replace('- ', ''),
  dashin: (l) => l.replace('- ', '-'),
  tab: (l) => l.replace(/^  /, '\t'),
  quote: (l) => l.replace(/: (\S+)$/, ': "$1'),
  addcolon: (l) => l.replace(/: (\S+)$/, ': $1: y'),
  drop: () => null,
  adddash: (l) => l.replace(/^( *)(\w)/, '$1- $2'),
};
export const cases = [];
for (const [m, fn] of Object.entries(HOW)) rows.forEach((l, i) => { const x = fn(l); if (x === l) return; const r = [...rows]; if (x === null) r.splice(i, 1); else r[i] = x; cases.push({ id: `${m} ${i + 1}`, text: `${r.join('\n')}\n` }); });
