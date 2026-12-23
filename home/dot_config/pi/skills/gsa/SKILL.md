---
name: gsa
description: Use for Microsoft Entra Global Secure Access (GSA, ZTNA, NaaS) development, incidents, deployments, or Kusto queries. Recognize ina-ztna-*, ina-gsa-*, Identity-ZTNA-*, Talon, PFE, PBS, Quasar, Conftrans, Delaware. Covers architecture, repositories, and clusters.
---

## GSA Overview and Acronyms

Global Secure Access (GSA) is Microsoft Entra's Security Service Edge platform,
also appearing under historical names Zero Trust Network Access (ZTNA),
and Network as a Service (NaaS). This product is owned by the IDNA (Identity
and Network Access) division under the MSEC (Microsoft Security) organization.

Edge deployments serve three traffic SKUs: Internet Access / Secure Web Gateway
(IA / SWG), Microsoft 365 (M365), and Private Access (PA). Edge infra and Helm
charts split into NaaS Standard and NaaS Premium.

Acronyms:
DP (Data path / Data plane)
CP (Control Plane / Management Plane)
LSM (Live Site Management)
CRI (Customer Reported Incident)
AFD (Azure Front Door)
RP (AFD / CDN Resource Provider)
DEC (Delaware Edge Client)
DES (Delaware Environment Service)
DSS (Delaware Slice Synchronizer)
Conftrans (Configuration Translator)
PBS (Policy Broker Service)
PFE/PBE (Porto Frontend / Porto Backend, Private Access)
CT (Control Tower)
UGMC (User Group Membership Cache)
LKG (Last Known Good)
ECS (Experimentation and Configuration Service, dynamic feature flags)
EV2 (ExpressV2, Azure rollout orchestration)
SDP/SDM (Safe Deployment Practices / Service Deployment Manager)
MDSD (Monitoring and Diagnostics Service Daemon, Geneva Linux Monitoring Agent)
TI (Threat Intelligence)
TLSi (TLS Inspection)
GICA1/GICA2 (GSA Intermediate CA 1 and 2, for TLSi with CloudPKI and Quasar)

## Config Delivery Architecture

Tenant configs flow from the Entra admin portal to thousands of tier1 Kubernetes edge pods:

1. Entra Portal: admins configure network policies and profiles.
2. GSA Control Plane: Management APIs persist policy changes; Distribution
   converts them into consumer-specific payloads over Service Bus; Deployment
   Manager exports edge configs downstream.
3. AFD RP: receives tenant profiles from GSA Control Plane; each Entra tenant
   registers as an RP profile named "<Entra tenant ID>-cdn".
4. AFD Delaware: stages config bundles, creates point-in-time snapshots via
   Snapper, orchestrates staged rollouts across shards and edges via StagerRunner
   and ShardManager, and aggregates cluster feedback via DES and HCA.
5. DEC (edge container): pulls LKG snapshots and streaming deployment instructions
   from Delaware to local disk, serves a loopback HTTP API, and reports feedback
   upstream.
6. Conftrans (edge container, alongside DEC): polls DEC, translates Bond bundles
   into local files, pushes cert bindings to Roxy, and pushes network policies to
   PBS over local HTTP.
7. PBS (edge container): loads policy files from Conftrans, validates and enforces
   per-config size limits, transforms policies into consumer-specific protobufs,
   caches snapshots, streams updates over gRPC Discovery and xDS to consumers,
   and returns aggregated ACK/NACK feedback to Conftrans.
8. Edge pod datapath consumers: Talon, PFE, Control Tower, Tunnel Server, Quasar,
   and other local consumers (such as UGMC and DNS Proxy).

Key edge facts:
- Talon and PFE share one custom Envoy C++ binary in ina-ztna-core, packaged
  into separate runtime images with different bootstrap configs. Talon serves
  IA and M365; PFE serves PA. Never call PFE "Talon". Changes to shared Envoy
  filters affect all three SKUs.
- M365 Talon does not subscribe to PBS.
- Quasar reads GICA1 cert metadata from PBS, generates and rotates GICA2 certs
  via CloudPKI, and delivers TLSi certs to Talon over gRPC.
- Identifier mapping: Entra Portal's GSA Request ID is an OpenTelemetry trace
  ID from GSA Control Plane. PBS logs' AFD tenant ID column records the AFD RP
  Profile ID, not the RP's own AFD tenant ID. Delaware tracks operations,
  instructions (Instruction ID overlaps with legacy Deployment ID in older
  Conftrans and PBS fields), and Stager IDs.

Talon's config provider runs on the Envoy main thread and affects every policy
type: keep changes to an absolute minimum, and keep heavy operations off the
main thread. It is never acceptable to modify config provider outside of the
accepted convention (no changes in config provider are acceptable outside of
registering new enum, processor function, etc for new policy types).

Never gate one-time startup logic behind dynamically fetched (e.g. ECS)
feature flags. An unavailable flag can default to its fallback until container
restart. Use static config for startup decisions and evaluate dynamic flags
only on continuously re-evaluated runtime paths.

## Repository Map

Repos live in Azure DevOps orgs msazure/One and azurefrontdoor/development
Work items live in identitydivision (project Engineering)

Edge datapath and config delivery:
- ina-ztna-core: monorepo with shared Envoy filter engine (Talon, PFE), PBS,
  cert-validator, and component tests; Envoy is a forked git submodule.
- roxy-conftrans: Conftrans agent for Roxy and PBS; GSA releases target
  release/gsa/latest and ship via roxy-conftrans-Official and
  Evxecutor-Publish-roxy-conftrans-Container-Official-Ev2ManagedSDP.
- delaware-edgeclient: DEC.
- roxy: AFD nginx L7 reverse proxy and legacy shared edge configs.
- ina-gsa-quasar: CloudPKI cert generation and delivery for TLSi.
- ina-ztna-tunnel-service: Go datapath gateway terminating client and branch tunnels.
- Identity-ZTNA-Control-Tower: policy evaluation and access control.

Shared contracts and libraries:
- INA-ZTNA-Protos: shared protobufs consumed as git submodules across GSA repos;
  sync submodules before editing since updates affect multiple services.
- ina-ztna-featureflags: shared ECS feature flag client library.
- ina-ztna-nugets (also cloned as nugets): shared Microsoft.Naas NuGet packages
  for the management plane.
- sharedschemas, deployment-shared, bondutilities (azurefrontdoor/development):
  shared AFD schemas, NuGet libraries, and Bond utilities.

Deployment, observability, docs, and testing:
- ina-gsa-helm-charts: GSA naas-standard and naas-premium edge Helm charts.
- ina-gsa-helmroll: GSA C# rollout definitions compiled into EV2 artifacts;
  with ina-gsa-helm-charts, replaces AFD's shared roxy charts and helmroll
  (azurefrontdoor/development) for GSA.
- ina-ztna-geneva: Geneva monitoring accounts, log schemas, metrics, and
  monitors (MSNaasPublic, MSNaasTest, NaasFF).
- Compute-Runtime-Tux: Linux Monitoring Agent (mdsd) source for debugging
  telemetry or OTel ingestion.
- ina-ztna-dochub: EngHub docs and troubleshooting guides (aka.ms/ztnatsg).
- ina-ztna-testhub: EdgeSpecs conformance tests.
- Identity-ZTNA-MGMT-E2E-Tests, Identity-ZTNA-NaaS-Agent-E2ETesting-Infra:
  control plane and agent E2E suites.

Upstream GSA Control Plane and Portal:
- Identity-ZTNA-Portal: Entra admin center portal extension.
- Identity-ZTNA-MGMT-Api: Public and Internal OData management APIs.
- Identity-ZTNA-MGMT-Distribution: policy distribution microservice.
- Identity-ZTNA-MGMT-Deployment-Manager: config delivery orchestration microservice.
- Identity-ZTNA-MGMT-LSM: Live Site Management service.
- Identity-ZTNA-MGMT-Shared-Infra: shared control plane deployment and infra tooling.
- INA-ZTNA-Nighthawks: agent policies and agent services.
- AD-madrid-MSGraph: MS Graph service for Conditional Access APIs.

Upstream AFD RP and Delaware:
- cdnrp (azurefrontdoor/development), Networking-Frontdoor-ControlPlane:
  AFD / CDN RP and control plane.
- Networking-Frontdoor-Delaware, delaware-frontend (azurefrontdoor/development):
  Delaware deployment orchestration backend.
- StagerRunner, ShardManager, snapper, Delaware-SliceSynchronizer,
  delaware-environmentservice, delaware-healthcheckaggregator,
  Delaware-DeploymentSpecs, database-operative (azurefrontdoor/development):
  Delaware rollout execution, sharding, snapshots, slice sync, cluster feedback
  aggregation, EV2 specs, and DB maintenance.

Telemetry and Kusto Clusters

- GSA Datapath Edge: https://idsharedscus.southcentralus.kusto.windows.net (INT/Test: NaasTest; Prod: NaasProd)
- GSA Control Plane: https://idsharedwus.kusto.windows.net (Dev/INT/Prod: ZTNAMgmtPlaneDev, ZTNAMgmtPlaneInt, ZTNAMgmtPlaneProd)
- AFD CDN RP: https://azurecdn.kusto.windows.net (INT/Staging: azurecdndfmds; Prod: azurecdnmds, plus APEXCRIDiagnosis for CRI diagnostic functions)
- AFD Delaware: https://delawaretestcluster.kusto.windows.net (INT/Staging: test-database)
- AFD Delaware: https://delawareprodcluster.kusto.windows.net (Prod: DeploymentDatabase)

ALWAYS use idsharedscus.southcentralus.kusto.windows.net when querying NaasTest and NaasProd databases.
