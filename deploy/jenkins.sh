#!/usr/bin/env bash
set +x
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

action=${1:-all}
registry=${HARBOR_REGISTRY:-192.168.75.128:8443}
project=${HARBOR_PROJECT:-jk-k3s}
namespace=${KUBE_NAMESPACE:-jk-k3s}
backend=${BACKEND_UPSTREAM:-}

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

case "$action" in
    all|build|push|deploy) ;;
    *) fail 'Usage: bash deploy/jenkins.sh [all|build|push|deploy]' ;;
esac

[[ $registry =~ ^[a-z0-9][a-z0-9.-]*(:[0-9]+)?$ ]] ||
    fail 'HARBOR_REGISTRY must be a host and optional port.'
[[ $project =~ ^[a-z0-9]+([._-][a-z0-9]+)*$ ]] ||
    fail 'HARBOR_PROJECT must be a Harbor project name.'
[[ $namespace =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] ||
    fail 'KUBE_NAMESPACE must be a Kubernetes namespace.'
[[ -z $backend || $backend =~ ^https?://[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]+)?$ ]] ||
    fail 'BACKEND_UPSTREAM must be empty or an HTTP(S) origin without a path.'
[[ ${BUILD_NUMBER:-} =~ ^[0-9]+$ ]] ||
    fail 'BUILD_NUMBER must be the Jenkins build number.'

revision=$(git rev-parse --short=12 HEAD)
image="$registry/$project/jk-k3s:$revision-$BUILD_NUMBER"

build_image() {
    DOCKER_BUILDKIT=1 docker build --pull \
        --secret id=company_npmrc,src=.npmrc \
        --tag "$image" .
}

push_image() (
    docker_config=$(mktemp -d)
    trap 'rm -r -- "$docker_config"' EXIT
    export DOCKER_CONFIG="$docker_config"

    printf '%s' "$HARBOR_PASSWORD" |
        docker login "$registry" --username "$HARBOR_USER" --password-stdin
    docker push "$image"
)

deploy_image() (
    rendered=$(mktemp -d)
    trap 'rm -r -- "$rendered"' EXIT

    kubectl set image --local -f deploy/deployment.yaml web="$image" -o yaml > "$rendered/image.yaml"
    kubectl set env --local -f "$rendered/image.yaml" BACKEND_UPSTREAM="$backend" -o yaml > "$rendered/deployment.yaml"
    kubectl -n "$namespace" apply -f "$rendered/deployment.yaml" -f deploy/service.yaml
    kubectl -n "$namespace" rollout status deployment/jk-k3s --timeout=180s
    kubectl -n "$namespace" get service jk-k3s
)

if [[ $action == all || $action == build ]]; then
    [[ -f .npmrc && -r .npmrc ]] ||
        fail 'The project .npmrc must be readable.'
fi
if [[ $action == all || $action == push ]]; then
    : "${HARBOR_USER:?Bind the Harbor username to HARBOR_USER.}"
    : "${HARBOR_PASSWORD:?Bind the Harbor password to HARBOR_PASSWORD.}"
fi
if [[ $action == all || $action == deploy ]]; then
    [[ -n ${KUBECONFIG:-} && -f $KUBECONFIG && -r $KUBECONFIG ]] ||
        fail 'Set KUBECONFIG to a readable Jenkins secret file.'
fi

case "$action" in
    all)
        build_image
        push_image
        deploy_image
        ;;
    build) build_image ;;
    push) push_image ;;
    deploy) deploy_image ;;
esac
