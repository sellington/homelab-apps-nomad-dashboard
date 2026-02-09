job "nomad-dashboard" {
  datacenters = ["homelab"]
  type        = "service"

  constraint {
    attribute = "${attr.unique.hostname}"
    value     = "docker"
  }

  group "app" {
    network {
      port "http" {
        to = 3000
      }
    }

    service {
      name = "nomad-dashboard"
      port = "http"
      tags = [
        "traefik.enable=true",
        "traefik.http.routers.nomad-dashboard.rule=Host(`dashboard.lab.sellingtron.com`)",
        "traefik.http.routers.nomad-dashboard.entrypoints=websecure",
        "traefik.http.routers.nomad-dashboard.tls.certresolver=letsencrypt",
      ]
    }

    task "server" {
      driver = "docker"

      config {
        image = "localhost:5001/nomad-dashboard:v2"
        ports = ["http"]
      }

      env {
        FORCE_UPDATE = "2025-12-18-05-13"
        NOMAD_ADDR = "http://10.1.1.56:4646"
        # Port 3000 is the internal port exposed by the container
        PORT       = "3000"
      }

      resources {
        cpu    = 200
        memory = 256
      }
    }
  }
}
