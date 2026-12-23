#!/usr/bin/env bash
# Sets up (or updates) the Story Library relay on Cloud Run. Safe to run again.
set -euo pipefail
P="${1:?usage: deploy.sh PROJECT_ID}"; R=us-central1; SA="story-relay@$P.iam.gserviceaccount.com"; B="$P-story-relay"
cd "$(dirname "$0")"
gcloud config set project "$P" -q
echo "== turning on services"; gcloud services enable run.googleapis.com artifactregistry.googleapis.com storage.googleapis.com
echo "== private bucket for finished answers (deleted after 3 days)"
gcloud storage buckets describe "gs://$B" >/dev/null 2>&1 || gcloud storage buckets create "gs://$B" --location=$R --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=0
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":3}}]}' > /tmp/lc.json; gcloud storage buckets update "gs://$B" --lifecycle-file=/tmp/lc.json
echo "== relay account: may only use that bucket"
gcloud iam service-accounts describe "$SA" >/dev/null 2>&1 || { gcloud iam service-accounts create story-relay --display-name="Story Library relay"; sleep 10; }
gcloud storage buckets add-iam-policy-binding "gs://$B" --member="serviceAccount:$SA" --role=roles/storage.objectUser >/dev/null
echo "== building here, under your own login (no extra permissions for Google's build robot)"
REPO=cloud-run-source-deploy; IMG="$R-docker.pkg.dev/$P/$REPO/story-relay:latest"
gcloud artifacts repositories describe $REPO --location=$R >/dev/null 2>&1 || gcloud artifacts repositories create $REPO --location=$R --repository-format=docker
gcloud auth configure-docker "$R-docker.pkg.dev" -q >/dev/null 2>&1
docker build -q -t "$IMG" .
for i in 1 2 3 4 5 6 7 8 9 10; do docker push -q "$IMG" && break; echo "upload try $i dropped, retrying"; [ $i = 10 ] && exit 1; sleep 4; done
echo "== deploying"
gcloud run deploy story-relay --image "$IMG" --region=$R --service-account="$SA" --set-env-vars="BUCKET=$B" \
  --no-cpu-throttling --min-instances=0 --max-instances=1 --cpu=1 --memory=512Mi --concurrency=80 --timeout=900 --allow-unauthenticated --quiet
echo "RELAY URL: $(gcloud run services describe story-relay --region=$R --format='value(status.url)')"
