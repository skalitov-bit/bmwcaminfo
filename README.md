<div align="center">

# SpeedCAM for BMW iDrive 7

### See what the next camera checks.

**Camera alerts for speed, seat belt and phone use on your BMW’s own displays.**

[**Install with MGU Store**](#installation) · [**Download SpeedCAM**](https://github.com/skalitov-bit/bmwcaminfo/releases/latest) · [**Check coverage**](#coverage) · [**Support SpeedCAM**](#support-speedcam)

Free to use &nbsp;·&nbsp; Offline alerts &nbsp;·&nbsp; German, English and Russian menus and voice prompts

</div>

![Animated SpeedCAM alert on the head-up display and instrument cluster. Speed, seat belt and phone icons expand as the distance counts down.](docs/screenshots-0.9.111/displays.gif)

See the speed limit and remaining distance on your head-up display, instrument cluster or both. As the distance counts down, the bar grows. It turns red when you cross your chosen speed threshold. Seat belt and phone icons appear when the camera record includes those details.

**[New in 0.9.111](https://github.com/skalitov-bit/bmwcaminfo/releases/tag/aurelm_speed_camera_warning%400.9.111)** · Larger animated icons keep the distance visible. The HUD now gives BMW call and media lists priority, while the instrument cluster can keep showing the alert.

*These previews use the English interface from SpeedCAM 0.9.111 with simulated driving data. The example camera in Tbilisi is illustrative.*

## Follow the road ahead

A camera on a parallel street can be closer than the one on your road. With a regional map installed, SpeedCAM uses road connections, your heading and recent movement to predict which camera lies ahead. If the road ends at a T-junction, the prediction can stop there. Without a local map, SpeedCAM still uses your GPS trajectory and the curve of your path.

![Camera map in Tbilisi with a red approach line, three enforcement icons and a 60 km/h limit](docs/screenshots-0.9.111/map.png)

**Green** means no camera is predicted ahead. **Yellow** leads to the next camera. **Red** means you are over the configured threshold. The side panel shows the point ahead by default. You can also browse nearby points with touch or the iDrive controller.

Prefer a single large distance readout? Switch to **Radar**. In automatic mode, faster approaches trigger earlier warnings. For cameras marked as rear-facing, monitoring continues for 100 metres after you pass.

![Radar with a large distance readout, camera model, speed limit and vehicle speed](docs/screenshots-0.9.111/radar.png)

## On your BMW home screen

Choose **Settings → Displays → Large widget** to switch between Radar and Map. Both follow the active alert, so the distance matches the HUD.

| Radar | Map |
|:---:|:---:|
| ![Radar widget showing a speed, seat belt and phone alert](docs/screenshots-0.9.111/radar-widget.png) | ![Map widget showing the approach line and camera on the streets of Tbilisi](docs/screenshots-0.9.111/map-widget.png) |
| The full HUD layout in a home screen tile. | The next camera in the context of the road. |

## Make it yours

Switch between **Full** and **Compact** HUD layouts, move the alert, adjust its size from **70% to 100%** and preview it while parked.

![SpeedCAM settings with notifications, sound, displays, maps, language and project support](docs/screenshots-0.9.111/settings.png)

<details>
<summary><strong>See display options and HUD positioning</strong></summary>

![Displays with simultaneous cluster and HUD output selected and a choice of large widget](docs/screenshots-0.9.111/displays.png)

![HUD preview with position, size, layout and progress bar controls](docs/screenshots-0.9.111/hud-settings.png)

</details>

<details>
<summary><strong>Choose what you see and hear across 22 alert categories</strong></summary>

Want a spoken speed camera warning and a silent reminder near a school? Select banners and voice prompts independently. School crossings and speed bumps are off by default. You can also set a warning distance, a speed threshold and a repeat at 200 metres.

![Notification settings with separate visual and spoken alert lists](docs/screenshots-0.9.111/notifications.png)

![Individual banner switches for speed, average speed, red lights, schools and other alert types](docs/screenshots-0.9.111/types.png)

</details>

<details>
<summary><strong>Balance the voice, beeper and music</strong></summary>

Choose from eight beeper sounds. Set the voice and beeper levels separately, soften the beeper during speech and listen before saving. PulseAudio + Overlay is the default for new installations. M4A + Overlay remains available. Music ducking and mixing depend on the vehicle and audio mode.

![Audio mixer with separate voice and beeper controls, music ducking and playback preview](docs/screenshots-0.9.111/mixer.png)

</details>

<details>
<summary><strong>Add your own points by GPS or coordinates</strong></summary>

Save your current location or enter latitude, longitude and an optional heading. You can also exclude a camera from alerts. Exclusions survive database updates.

![Manual coordinate entry with latitude, longitude and vehicle heading](docs/screenshots-0.9.111/coordinates.png)

</details>

## Coverage

**27 countries · 607,528 database records** in the [12 December 2026 snapshot](https://github.com/skalitov-bit/speedcam-db/releases/tag/db-1797065269-64af513175d2). The total includes cameras and other road points. Coverage, camera models and enforcement details vary by location.

| Country | Country | Country |
|---|---|---|
| 🇦🇲 Armenia | 🇦🇹 Austria | 🇦🇿 Azerbaijan |
| 🇧🇾 Belarus | 🇧🇪 Belgium | 🇫🇮 Finland |
| 🇫🇷 France | 🇬🇪 Georgia | 🇩🇪 Germany |
| 🇮🇱 Israel | 🇮🇹 Italy | 🇰🇿 Kazakhstan |
| 🇰🇬 Kyrgyzstan | 🇱🇻 Latvia | 🇱🇹 Lithuania |
| 🇲🇩 Moldova | 🇳🇱 Netherlands | 🇵🇱 Poland |
| 🇷🇺 Russia | 🇪🇸 Spain | 🇸🇪 Sweden |
| 🇨🇭 Switzerland | 🇹🇷 Türkiye | 🇺🇦 Ukraine |
| 🇦🇪 United Arab Emirates | 🇬🇧 United Kingdom | 🇺🇿 Uzbekistan |

**Camera database** · Use the refresh button on **Map** to get the [latest database](https://github.com/skalitov-bit/speedcam-db/releases/latest). Once the data is installed, alerts work offline. If an update fails, the installed database stays in use.

**Offline road maps** · Open **Settings → Maps** to download, update or remove individual maps. The [map catalog](https://github.com/skalitov-bit/speedcam-db/tree/main/maps) offers 105 downloads across seven countries, including Russia by region, Germany by federal state, Kazakhstan in two parts, Belarus, Kyrgyzstan, the United Arab Emirates and **Georgia**. Camera alerts also work in supported countries without a downloadable road map.

When SpeedCAM detects a compatible writable HDD, it offers to move your maps and verifies every file before switching. Map storage increases from 128 MiB to 4 GiB. The camera database stays separate.

Road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. The line shows a predicted path. Use your navigation app for turn-by-turn directions.

## Installation

1. On a BMW with **MGU iDrive 7**, open **MGU Store** and select the **Releases** channel.
2. Add both repository sources, `skalitov-bit/bmwcaminfo` and `cauliflowermossgrape/idrive7-apps`.
3. Check for updates and select **SpeedCAM → Install** or **Update**. Restart MGU if the store shows **Restart pending**.
4. Choose German, English or Russian, update the camera database on **Map**, then select your displays and test the audio while parked.

[Download the latest release](https://github.com/skalitov-bit/bmwcaminfo/releases/latest) · [View the camera database](https://github.com/skalitov-bit/speedcam-db/releases/latest) · [Report an issue](https://github.com/skalitov-bit/bmwcaminfo/issues)

<details>
<summary><strong>Compatibility and required components</strong></summary>

**0.9.111** is labelled **gps test version**. HUD behaviour with BMW call and media lists has been checked in software and still needs in-car confirmation. GPS quality, display support, controller input and audio behaviour can vary with vehicle equipment and firmware. The central popup appears on the SpeedCAM Map tab. It does not overlay CarPlay.

MGU Store handles dependencies. Installing the standalone `.mgu` file alone leaves these components to install separately.

| Component | Minimum version |
|---|---:|
| bmwcaminfo-voice | 0.1.53 |
| idrive7-renderd | 2.1.18 |
| mgu-inputgate | 1.1.0 |
| mgu-deploy for the audio service | 0.7.0 |

</details>

## Support SpeedCAM

SpeedCAM and its camera database are free. If you enjoy using the app, a contribution helps fund development and testing. You can also star the repository or send a regional map request on [Telegram](https://t.me/skalitov).

**[Buy Me a Coffee](https://buymeacoffee.com/skalitov)** · **[CloudTips for Russia](https://pay.cloudtips.ru/p/93ccdd74)**

## Source and credits

[Source code for 0.9.111](https://github.com/skalitov-bit/bmwcaminfo/releases/download/aurelm_speed_camera_warning%400.9.111/SpeedCAM_0.9.111_Source.zip) · [Build checks](https://github.com/skalitov-bit/bmwcaminfo/releases/download/aurelm_speed_camera_warning%400.9.111/TEST-RESULTS.json) · [PulseAudio source and licenses](https://github.com/skalitov-bit/bmwcaminfo/releases/download/aurelm_speed_camera_warning%400.9.111/PulseAudio_Corresponding_Source.zip)

Based on [bmwcaminfo](https://github.com/andrug05/bmwcaminfo), with graphics components from [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps). Project code is available under the [MIT License](LICENSE). Third-party software, camera data and map data retain their respective licenses.

SpeedCAM is an independent project with no official BMW affiliation. Always follow posted signs and local traffic rules.
