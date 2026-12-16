# Release naming

The GPS evaluation series uses `SpeedCAM {version} gps test version` instead of `Stable`. Semantic package versions and tags remain numeric. Local tests do not confirm physical MGU support.

## MGU Store release notes

For each application release, summarize the user-visible changes from the release notes in `MGU_STORE_NOTES.json`. Set `version` to the new app version and provide short plain-text summaries in `ru`, `en` and `de`. Include this file in the source archive. Keep the version heading, product description and installation instructions out of the summaries.

The existing release and CI builds run `tools/build_store_catalog.py`. It reads the verified package version, adds localized headings and installation instructions, and generates both online and USB catalogs with English as the fallback. A mismatched version, missing translation or oversized description stops the build.

The catalog build also packages native/speedcam-cluster. Include that directory and the cluster tests in the source archive. Include every components[].artifact.name from the online catalog in the release assets and SHA256.json, including speedcam-cluster@<version>.tgz. Check the URL and digest of each component before switching the catalog.

After verifying the release packages, publish the generated online `store/catalog.json` as `catalog.json` in the GitHub release tagged `catalog`. Compare the downloaded catalog to the build output. Never upload the USB catalog to the online release.
