# Jenkins 自动部署到 K3s

Jenkins 自由风格任务从 Git 拉取代码，通过 **Execute shell** 运行 [deploy/jenkins.sh](../deploy/jenkins.sh)。脚本用 Node.js 24.16.0 和锁文件执行 `pnpm build`，将 Nginx 前端镜像推到 Harbor，再发布到 K3s。镜像以 Git 提交和 Jenkins 构建号标记。脚本等待 Deployment 滚动更新完成，并输出 Service 的 NodePort。

默认 Harbor 为 `192.168.75.128:8443`，Harbor 项目和 K3s 命名空间均为 `jk-k3s`。如环境不同，通过 Jenkins 任务的环境变量 `HARBOR_REGISTRY`、`HARBOR_PROJECT` 和 `KUBE_NAMESPACE` 覆盖。

## 1. 准备 Harbor 和 Jenkins 构建节点

1. 在现有 Harbor 创建私有项目 `jk-k3s`。准备一个可推送该项目镜像的账号和一个只有拉取权限的账号。
2. 用实际执行任务的 Linux 节点上的 Jenkins 用户确认 `bash --version`、`git --version`、`docker buildx version`、`docker info` 和 `kubectl version --client` 可运行。若 Jenkins 在容器中，从实际执行任务的容器验证这些命令和 Docker daemon 访问权限。
3. 确认构建节点能访问项目 Git 仓库、Docker Hub、私有 npm Registry、Harbor 和 K3s API。Harbor 使用内网 CA 时，将原有 `ca.crt` 放到构建所用 Docker daemon 的 `/etc/docker/certs.d/192.168.75.128:8443/ca.crt`。已有 Harbor 的健康检查可在虚拟机上运行。

```bash
curl -fsS --cacert /opt/harbor-certs/ca.crt https://192.168.75.128:8443/api/v2.0/health
```

如果 `8443` 超时，在 Harbor 虚拟机运行 `sudo docker compose --project-directory /opt/harbor ps -a` 查看容器状态，并用 `sudo ss -ltnp '( sport = :8443 )'` 确认入口是否监听。

K3s 的 containerd 需要单独信任 Harbor CA。在每个会调度应用的节点放置 CA 公共证书并把以下配置合并到 `/etc/rancher/k3s/registries.yaml`，保留已有条目。主节点的服务是 `k3s`，工作节点是 `k3s-agent`。变更后重启相应服务并确认节点重新进入 `Ready`。

```yaml
configs:
  '192.168.75.128:8443':
    tls:
      ca_file: /etc/rancher/k3s/harbor-ca.crt
```

## 2. 准备 K3s 命名空间和共用发布凭据

在 K3s 主节点执行本节。每个应用命名空间都要用 Harbor 的拉取账号创建一份 `harbor-pull`。下面以 `jk-k3s` 为例。

```bash
sudo k3s kubectl create namespace jk-k3s --dry-run=client -o yaml | sudo k3s kubectl apply -f -
read -rp 'Harbor 拉取账号: ' harbor_pull_user
read -rsp 'Harbor 拉取凭据: ' harbor_pull_password
echo
sudo k3s kubectl -n jk-k3s create secret docker-registry harbor-pull \
  --docker-server=192.168.75.128:8443 \
  --docker-username="$harbor_pull_user" \
  --docker-password="$harbor_pull_password" \
  --dry-run=client -o yaml | sudo k3s kubectl apply -f -
unset harbor_pull_user harbor_pull_password
```

### 创建共用账号和发布角色

为 Jenkins 创建一个共用的 ServiceAccount。角色只包含当前部署脚本使用的 Deployment 和 Service 权限。后续通过目标命名空间内的 RoleBinding 给账号授权。

```bash
sudo k3s kubectl apply -f - <<'EOF'
apiVersion: v1
kind: Namespace
metadata:
  name: jenkins-deploy
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: jenkins-deployer
  namespace: jenkins-deploy
automountServiceAccountToken: false
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: jenkins-deployer
rules:
  - apiGroups: [apps]
    resources: [deployments]
    verbs: [get, list, watch, create, patch]
  - apiGroups: ['']
    resources: [services]
    verbs: [get, create, patch]
---
apiVersion: v1
kind: Secret
metadata:
  name: jenkins-deployer-token
  namespace: jenkins-deploy
  annotations:
    kubernetes.io/service-account.name: jenkins-deployer
type: kubernetes.io/service-account-token
EOF
```

### 给应用命名空间授权

先创建目标命名空间，再执行下面的授权命令。新增应用时，把第一行改成那个应用的命名空间并再执行一次。现有 kubeconfig 会获得新命名空间的发布权限。

```bash
app_namespace=jk-k3s
sudo k3s kubectl -n "$app_namespace" create rolebinding jenkins-deployer \
  --clusterrole=jenkins-deployer \
  --serviceaccount=jenkins-deploy:jenkins-deployer \
  --dry-run=client -o yaml | sudo k3s kubectl -n "$app_namespace" apply -f -
```

### 生成一份 kubeconfig

下面的命令把集群 CA、API 地址和共用账号令牌写到家目录里的 `jenkins-k3s-deploy.kubeconfig`。这份文件由同一 K3s 集群上的多个 Jenkins 任务共用。

```bash
sudo k3s kubectl -n jenkins-deploy wait --for=jsonpath='{.data.token}' secret/jenkins-deployer-token --timeout=30s
(
  set -eu
  umask 077
  k3s_ca="$(sudo k3s kubectl config view --raw --minify -o jsonpath='{.clusters[0].cluster.certificate-authority-data}')"
  token_b64="$(sudo k3s kubectl -n jenkins-deploy get secret jenkins-deployer-token -o jsonpath='{.data.token}')"
  k3s_delivery_token="$(printf '%s' "$token_b64" | base64 -d)"
  test -n "$k3s_ca"
  test -n "$k3s_delivery_token"
  kubeconfig_file="$(mktemp "$HOME/.jenkins-k3s-deploy.XXXXXX")"
  trap 'rm -f -- "$kubeconfig_file"' EXIT
  cat > "$kubeconfig_file" <<EOF
apiVersion: v1
kind: Config
clusters:
  - name: k3s
    cluster:
      server: https://192.168.75.128:6443
      certificate-authority-data: $k3s_ca
users:
  - name: jenkins-deployer
    user:
      token: $k3s_delivery_token
contexts:
  - name: jenkins-k3s
    context:
      cluster: k3s
      user: jenkins-deployer
current-context: jenkins-k3s
EOF
  mv -f -- "$kubeconfig_file" "$HOME/jenkins-k3s-deploy.kubeconfig"
)
sudo k3s kubectl --kubeconfig "$HOME/jenkins-k3s-deploy.kubeconfig" auth can-i patch deployments -n jk-k3s
sudo k3s kubectl --kubeconfig "$HOME/jenkins-k3s-deploy.kubeconfig" auth can-i patch deployments --all-namespaces
```

两项检查预期依次输出 `yes` 和 `no`。将家目录里的 `jenkins-k3s-deploy.kubeconfig` 复制到用于上传凭据的电脑。

## 3. 配置 Jenkins 任务

在 Jenkins Credentials 添加共用 K3s 凭据，并用现有的 `jenkins-harbor` 作为 Harbor 凭据。需要发布的任务按下表绑定。

| ID                   | Jenkins 类型           | 绑定变量                           | 内容                                         |
| -------------------- | ---------------------- | ---------------------------------- | -------------------------------------------- |
| `jenkins-harbor`     | Username with password | `HARBOR_USER` 和 `HARBOR_PASSWORD` | Harbor 推送账号和凭据                        |
| `jenkins-k3s-deploy` | Secret file            | `KUBECONFIG`                       | 上一步生成的 `jenkins-k3s-deploy.kubeconfig` |

脚本自动读取项目根目录的 `.npmrc`，安装依赖时通过 BuildKit 临时挂载。该文件包含私有 Registry 的明文令牌，推送前请确认仓库访问权限。

1. 将包含 `deploy/jenkins.sh` 的项目提交并推到 GitHub。
2. 在 Jenkins 新建 **Freestyle project（自由风格项目）**。在 **Source Code Management（源码管理）** 选择 **Git**，填写仓库地址、部署分支和所需的检出凭据。如果有多个构建节点，把任务限制到已准备好的 Linux 节点。
3. 在 **Build Environment（构建环境）** 勾选 **Use secret text(s) or file(s)**，按表格添加一个 **Secret file** 绑定和一个 **Username and password (separated)** 绑定。该选项由 Jenkins 的 **Credentials Binding** 插件提供。
4. 在 **Build Steps（构建步骤）** 添加 **Execute shell**，填入下面的命令。Jenkins 会自动提供 `BUILD_NUMBER`。
5. 在 **Build Triggers（构建触发器）** 启用 **Poll SCM**，填入 `H/5 * * * *`。保存后手动点击一次 **Build Now** 验证，再推送一个提交确认能触发自动部署。

```bash
bash deploy/jenkins.sh
```

复用凭据时，各应用任务用 `KUBE_NAMESPACE` 指定它的发布命名空间。`jk-k3s` 任务默认发布到 `jk-k3s`。

先部署前端时，`BACKEND_UPSTREAM` 留空。此时可打开页面，API 和上传返回 503。接入后端时，将任务的 `BACKEND_UPSTREAM` 环境变量设为 K3s Pod 可访问的 HTTP(S) 源地址，例如 `http://api.jk-k3s.svc.cluster.local:8080`。

## 4. 验收与回滚

从 Jenkins 日志最后的 Service 输出读取 `PORT(S)`。例如显示 `80:31234/TCP` 时，访问 `http://192.168.75.128:31234/login`。刷新 `/login`，以及登录后的 `/system/user`，应能加载页面。不存在的 `/assets/` 文件应返回 404。配置后端后，验证登录与上传请求确实到达后端。

```bash
sudo k3s kubectl -n jk-k3s get deployment,pods,service
sudo k3s kubectl -n jk-k3s get events --sort-by=.lastTimestamp
```

前端版本有问题时，保留旧镜像可通过 K3s 回滚到上一个版本。随后在部署分支修复或撤销有问题的提交，让下一次自动发布与 Git 对齐。

```bash
sudo k3s kubectl -n jk-k3s rollout undo deployment/jk-k3s
sudo k3s kubectl -n jk-k3s rollout status deployment/jk-k3s
```
