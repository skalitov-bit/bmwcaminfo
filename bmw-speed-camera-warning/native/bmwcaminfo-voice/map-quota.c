// Linux x86_64 MGU. Only read the quota record, never enable or set quotas.
#include <sys/quota.h>
#include <sys/stat.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <limits.h>
#include <inttypes.h>

_Static_assert(Q_GETQUOTA == 0x800007, "Linux generic quota ABI required");
static void query(const char *device, int type, int id) {
    struct dqblk q = {0};
    if (quotactl(QCMD((unsigned)Q_GETQUOTA, type), device, id, (char *)&q) != 0) {
        printf("{\"errno\":%d}", errno);
        return;
    }
    // Limits are in 1 KiB blocks. curspace is already bytes.
    printf("{\"valid\":%u,\"usedBytes\":%" PRIu64 ",\"softKiB\":%" PRIu64
           ",\"hardKiB\":%" PRIu64 ",\"usedInodes\":%" PRIu64
           ",\"softInodes\":%" PRIu64 ",\"hardInodes\":%" PRIu64
           ",\"blockGraceUntil\":%" PRIu64 ",\"inodeGraceUntil\":%" PRIu64 "}",
           q.dqb_valid, q.dqb_curspace, q.dqb_bsoftlimit, q.dqb_bhardlimit,
           q.dqb_curinodes, q.dqb_isoftlimit, q.dqb_ihardlimit, q.dqb_btime, q.dqb_itime);
}
static int number(const char *s) {
    char *end;
    errno = 0;
    long n = strtol(s, &end, 10);
    if (errno || *end || end == s || n < 0 || n > INT_MAX) exit(2);
    return (int)n;
}
int main(int argc, char **argv) {
    if (argc != 4 || strncmp(argv[1], "/dev/", 5) != 0) return 2;
    struct stat dev;
    if (stat(argv[1], &dev) || !S_ISBLK(dev.st_mode)) return 3;
    int uid = number(argv[2]);
    int gid = !strcmp(argv[3], "-") ? -1 : number(argv[3]);
    printf("{\"user\":");
    query(argv[1], USRQUOTA, uid);
    printf(",\"group\":");
    if (gid < 0) printf("null");
    else query(argv[1], GRPQUOTA, gid);
    puts("}");
    return 0;
}
