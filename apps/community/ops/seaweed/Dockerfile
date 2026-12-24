FROM chrislusf/seaweedfs:4.59@sha256:99e4fa17c0e5e449e75faa67957a6216b4c342f9c5ab868474c25d5f028c3aef
# Alpine 3.24 package; retain the pinned Seaweed binary and existing data format.
RUN apk add --no-cache socat=1.8.1.3-r0
COPY apps/community/ops/seaweed/entrypoint.sh apps/community/ops/seaweed/forward-s3.sh /opt/community-seaweed/
ENTRYPOINT ["/opt/community-seaweed/entrypoint.sh"]
