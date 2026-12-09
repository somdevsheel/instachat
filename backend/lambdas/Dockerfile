# One image for both media functions; template.yaml picks the handler
# with ImageConfig.Command. A container image (not a zip) because sharp
# and ffmpeg are native binaries that must match Lambda's Linux:
# installing inside the Lambda base image gets the right ones.
FROM public.ecr.aws/lambda/nodejs:24

WORKDIR ${LAMBDA_TASK_ROOT}
COPY package.json package-lock.json ./
# Install scripts must run: ffmpeg-static downloads its ffmpeg binary here.
RUN npm ci --omit=dev && npm cache clean --force

COPY events.js imageProcessor.js videoProcessor.js reelTranscoder.js ./

# Default handler; the video function overrides it.
CMD ["imageProcessor.handler"]
