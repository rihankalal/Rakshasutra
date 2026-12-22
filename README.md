# Rakshasutra (रक्षासूत्र)

**Manja alerts for two-wheeler riders in Pune.**

Every winter, up to Makar Sankranti in January, Pune flies kites. Cut kites leave *manja*, a sharp,
often glass-coated string, hanging across roads at neck height. A rider cannot see it in time. In 2018 a
26-year-old doctor [died in Bhosari](https://medicaldialogues.in/unfortunate-26-year-old-woman-doctor-riding-moped-dies-as-kite-string-slashes-her-throat)
when manja cut her throat on her two-wheeler.

Rakshasutra lets riders mark where kites are flying or manja is lying, and warns other riders
**300 m before they reach it**, by voice and vibration, so they never have to look at the phone.
A *rakshasutra* is the thread tied on the wrist for protection: a thread that protects you from a
thread that harms.

**Live app:** https://main.d1fipccirhk75a.amplifyapp.com

| Home | Route | Kites ahead | Manja ahead |
|---|---|---|---|
| ![Map with the nearest zone and report buttons](docs/home.png) | ![Route to Swargate with the kite zones on it](docs/route.png) | ![Amber alert: kites flying, 240 m](docs/ride-kites.png) | ![Red alert: manja on road, 230 m](docs/ride-manja.png) |

| Kite in a tree |
|---|
| <img src="docs/kite-in-tree.jpg" alt="A red and white kite caught in the top of a roadside tree" width="200"> |

A kite caught beside a road in Pune, December 2026. Its string is too thin to see in the photo.

| Zone with a photo (English) | Zone with a photo (Marathi) |
|---|---|
| <img src="docs/zone-photo-en.png" alt="A tapped manja zone showing the photo a rider added, the number of reports and how long ago" width="220"> | <img src="docs/zone-photo-mr.png" alt="The same screen in Marathi" width="220"> |

When a rider adds a photo to a report, tapping the zone shows it, with the number of reports and how long ago the last one was.

> [!IMPORTANT]
> **Before you ride, do all four:**
> 1. **Turn battery saver off.** It can stop location updates, so an alert may never come.
> 2. **Allow precise location.** With only approximate location, you get no alerts and cannot report.
> 3. **Tap Start ride and keep the app open on screen.**
> 4. **Turn your volume up.** iPhones do not vibrate, so the voice matters even more.
>
> No alert does not mean the road is safe.

## Try it in one minute

You don't need to be in Pune or on a bike.

1. Open the **[demo link](https://main.d1fipccirhk75a.amplifyapp.com/?at=18.5310,73.8553)**. It places you in central Pune.
2. Turn the sound up.
3. Swipe up the bottom sheet and tap **▶ Try a 1-minute demo ride**.

The demo is a sped-up ride of about 45 seconds past a kite zone and a manja zone. Its zones are
samples, marked as demo data, and it sends no reports or votes.

### Install it on a phone

- **Android (Chrome):** open the live app, then menu ⋮ → *Add to Home screen* → *Install*.
- **iPhone (Safari):** open the live app, then Share → *Add to Home Screen*. iPhone browsers do not support vibration, so alerts there are voice and screen only.

For a real ride, mount the phone, tap **Start ride** and keep the app open on screen. Browsers stop
location updates when the app is in the background, and battery saver can do the same.

## What it does

- **One-tap reports:** "Report kites" or "Report manja", with an optional photo.
- **Plan a ride:** search for a place in Pune and see the kite and manja zones on the way.
  If you take your usual road instead, a new route is drawn from where you are. Alerts never depend on the route.
- **Hands-free ride mode:**

  | Distance | What happens |
  |---|---|
  | 500 m | The zone shows on screen in its colour, silently |
  | 300 m | Spoken alert, vibration, full amber (kites) or red (manja) panel |
  | 100 m | Second vibration and a darker panel. The alert is spoken a second time |
  | Ride over | "Still there?" keeps or clears the zone. It is never asked while riding |

- **In an emergency:** one tap opens the dialler on 108, Maharashtra's free ambulance number, and another
  sends a map link of your spot to someone you choose.
- **Three languages:** English, Hindi and Marathi. The Marathi alerts are recorded by a Pune rider.
- **Works on a weak connection:** the app opens offline and shows the last zones it saw.

### Keeping reports honest

- Reports of the same type within 150 m join one zone.
- A phone can report the same zone once every 5 minutes, and one network can send at most 30 reports
  or photos in 10 minutes.
- A zone with a single report is labelled "unconfirmed".
- A zone disappears 3 hours after its last report, or after 2 riders vote "Cleared". The two votes
  must come from different networks, and a new report or a "Still there" vote cancels them.
- Every photo is checked by Amazon Rekognition before anyone can see it.
- A report stores the spot and a random device id. A "Cleared" vote also stores a scrambled (hashed)
  form of the network address, which is deleted with the zone. For the spam limit, a hashed address is
  also counted for up to 10 minutes. No name or phone number is ever asked.

## How it works on AWS

```mermaid
flowchart LR
    subgraph Phone
        PWA["Rakshasutra web app<br/>React + MapLibre"]
    end
    subgraph AWS["AWS, ap-south-1 (Mumbai)"]
        AMP["Amplify Hosting"]
        LOC["Amazon Location Service<br/>maps, places, routes"]
        API["API Gateway<br/>HTTP API"]
        FN["Lambda<br/>Python 3.12"]
        DB[("DynamoDB<br/>zones, with TTL")]
        S3[("S3<br/>photos, deleted after 1 day")]
        REK["Amazon Rekognition<br/>photo moderation"]
    end
    POLLY["Amazon Polly"]

    AMP -->|app and voice clips| PWA
    LOC -->|map, search, scooter route| PWA
    PWA -->|zones, reports, votes| API --> FN --> DB
    FN -->|short-lived upload link| S3
    PWA -->|photo, sent directly| S3
    FN -->|checks each photo| REK --> S3
    POLLY -.->|English and Hindi clips,<br/>made once before deploy| AMP
```

| Service | Why it is here |
|---|---|
| **Amazon Location Service** | Dark and light maps, Pune-only place search, and scooter routes |
| **AWS Lambda** + **API Gateway** | One small Python function behind four routes, rate limited |
| **Amazon DynamoDB** | Stores zones; TTL removes expired ones without a scheduled job |
| **Amazon S3** | Optional photos in a private bucket, uploaded straight from the phone |
| **Amazon Rekognition** | Blocks violent or explicit photos before other riders see them |
| **Amazon Polly** | Neural voice (Kajal) for English and Hindi. Clips are made in advance, so an alert never waits for the network |
| **AWS Amplify Hosting** | Serves the app over HTTPS, which location access requires |
| **AWS SAM** | The whole backend in one file, [`backend/template.yaml`](backend/template.yaml) |

Distances to zones are worked out on the phone, so a rider's location is not sent to our server while
riding. The map, place search and routes come from Amazon Location Service, which receives the map
area, search text, start and destination they need.

### API

| Route | Purpose |
|---|---|
| `GET /zones` | All live zones |
| `POST /reports` | Report kites or manja; merges with a nearby zone |
| `POST /photos` | Get a short-lived link to upload one photo |
| `POST /zones/{id}/vote` | Vote `active` or `cleared` |

## Run it yourself

You need Node.js, Python 3.12, the AWS CLI (signed in) and the AWS SAM CLI.

**Backend**

```bash
cd backend
sam build
sam deploy --guided        # use region ap-south-1; note the ApiUrl and TableName it prints
python seed_demo.py <TableName> 12   # optional: sample zones for 12 hours
```

**Frontend**

Create an Amazon Location API key that allows maps, places and routes, and limit it to your own
website address. Then:

```bash
cd frontend
cp .env.example .env.local     # fill in the API key and the ApiUrl
npm install
npm run dev                    # http://localhost:5173
```

`frontend/deploy.ps1` publishes a build to Amplify Hosting. Change the app id at the top to yours.

## Tests

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest   # API, on in-memory AWS
cd frontend && npm test                                                 # browser tests (Microsoft Edge, or see playwright.config.js)
```

The 25 API tests cover merging, spam limits, expiry, votes and photo checks and bad input. The 39 browser tests cover
the first-run screen, refused or approximate location, reports, routes, languages, offline use and full rides with
simulated GPS.

## Limits

- Alerts are only as good as the reports. No alert does not mean the road is safe.
- There are no accounts, so a determined person can still send false reports or votes.
- Distance is measured in a straight line, so a zone on a nearby parallel road or under a flyover can
  alert too. We accept a false warning rather than miss a real one.
- The photo check blocks unsuitable pictures. It cannot tell whether a photo really shows kites or manja.
- It is sized for a city pilot: about 50 requests a second across all riders, or about 500
  riding at once. One attacker could still use up that limit.
- It covers the Pune area only.
- The app must stay open on screen during a ride.
- It needs precise location. With only approximate location (about 2 km off), it says so instead of
  giving wrong alerts, and it does not accept reports.

## Licence

[MIT](LICENSE)

## Credits

Built by Rihan for the WeMakeDevs AWS Winter Hacks, December 2026. Maps by Amazon Location Service,
drawn with [MapLibre GL JS](https://maplibre.org/) (BSD-3-Clause). Built with [React](https://react.dev/)
and [Vite](https://vite.dev/) (MIT).
