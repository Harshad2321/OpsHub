# Kubernetes reference

`infra/k8s` models the three backend services and three frontends. Each component has a Deployment and ClusterIP Service. A TLS Ingress routes REST, Socket.IO, and the frontend paths. A ConfigMap holds non-sensitive settings, and the Secret example shows the expected credential keys.

Render the manifests locally to inspect the resource names, routing, and references.

```sh
kubectl kustomize infra/k8s
```

The hostnames and secret values are examples. The manifests reference local example image tags and assume external PostgreSQL, a MongoDB replica set, and Redis. The render check verifies the manifest assembly. Docker Compose is the runnable demo described in the [README](../README.md#run-locally).
