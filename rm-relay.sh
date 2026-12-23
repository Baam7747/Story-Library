# Removes the relay pieces, by exact name. Nothing else in the project is touched.
P=gen-lang-client-0185528954; R=us-central1; REPO=cloud-run-source-deploy
gcloud config set project $P -q 2>/dev/null
gcloud run services delete story-relay --region=$R -q
gcloud storage rm -r gs://$P-story-relay
gcloud storage rm -r gs://run-sources-$P-$R
pk=$(gcloud artifacts packages list --repository=$REPO --location=$R --format='value(name.basename())' 2>/dev/null)
echo "program files found: $pk"
if [ "$pk" = "story-relay" ]; then gcloud artifacts repositories delete $REPO --location=$R -q; else echo "SKIPPED: unexpected contents"; fi
gcloud iam service-accounts delete story-relay@$P.iam.gserviceaccount.com -q
rm -rf ~/sl ~/deploy.log
echo "===== LEFT ====="
echo "- services:"; gcloud run services list --format='value(metadata.name)'
echo "- storage:"; gcloud storage ls
echo "- program files:"; gcloud artifacts repositories list --format='value(name)' 2>/dev/null
echo "- accounts:"; gcloud iam service-accounts list --format='value(email)'
echo "===== END ====="
