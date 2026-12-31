FROM chrislusf/seaweedfs:4.60@sha256:0a796e4ce986c7ebe3993de8b356ef5c702fe113f18ce999b82f872170e98bae
# Alpine 3.24 package; retain the pinned Seaweed binary and existing data format.
RUN apk add --no-cache socat=1.8.1.3-r0
COPY apps/community/ops/seaweed/entrypoint.sh apps/community/ops/seaweed/forward-s3.sh /opt/community-seaweed/
ENTRYPOINT ["/opt/community-seaweed/entrypoint.sh"]
