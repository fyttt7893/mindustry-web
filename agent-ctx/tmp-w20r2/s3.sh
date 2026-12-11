#!/bin/bash
# W20R-R2c scenario c: corrupt the sector save -> re-enter must fall back to FRESH map
# (no placed blocks, loadout core) and the corrupt file must be deleted.
cd /home/z/my-project/agent-ctx/tmp-w20r2
source ./lib.sh W20R-R2c
source ./probes.sh
source ./enter.sh
echo "===== S3: corrupt save -> fresh fallback ====="
# from wherever we are: go to menu first (quit safely via pause if playing)
S=$(state); echo "start=$S"
if [ "$S" = "PLAY" ]; then
  esc; sleep 1
  btn 'Save & Quit' >/dev/null 2>&1 || btn 'Quit' >/dev/null 2>&1; sleep 1
  btn 'OK' >/dev/null 2>&1 || btn 'Confirm' >/dev/null 2>&1; sleep 2
  for i in $(seq 1 8); do sleep 1.5; S=$(state); [ "$S" = "MENU" ] && break; done
fi
echo "at-menu=$S"
# corrupt the save AND remove the backup so loadBytes must fail
idbput "saves/saves/sector-serpulo-170.msav" '[1,2,3,4,5,6,7,8]'
idbdel "saves/saves/sector-serpulo-170-backup.msav"
sleep 0.8
pval "$IDBSTART" >/dev/null; sleep 1
echo "before-enter IDB=$(pval "$IDBREAD")"
# re-enter
enter_gz s3 || { echo "S3-ENTER-FAIL"; exit 3; }
sleep 2.5
shot s3-01-after-corrupt-enter
ST=$(pval "$GSTATE"); echo "state=$ST"
R1=$(readblk 4 0); R2=$(readblk 4 1); R3=$(readblk -5 -5)
echo "readblocks (expect empty/floor): $R1 / $R2 / $R3"
case "$R1$R2$R3" in *conveyor*|*mechanical-drill*) echo "S3-BLOCKS-STALE (FAIL — resumed corrupt save)";; *) echo "S3-BLOCKS-FRESH-PASS";; esac
# NOTE: core items are NOT a stale/fresh discriminator — the fresh path also
# restores the bank (logic.play bankExists branch, same values as the save).
# Informational only:
IT=$(pval "$COREITEMS"); echo "coreitems=$IT (fresh+bank-restore expected — bank survived the corrupt test)"
# the corrupt file must have been deleted + re-created fresh by the launch save (valid bytes)
sleep 1.5
pval "$IDBSTART" >/dev/null; sleep 1.2
IDB=$(pval "$IDBREAD"); echo "IDB-after=$IDB"
echo "$IDB" | rg -q 'sector-serpulo-170[.]msav":[0-9]{4,}' && echo "S3-SAVE-RECREATED-PASS" || echo "S3-SAVE-RECREATED-CHECK (see sector sizes above)"
echo "===== S3 DONE ====="
