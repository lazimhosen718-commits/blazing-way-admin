# BLAZING-WAY Customer APK v12.0 — Android Signing Setup (বাংলা)

এই ধাপগুলো শুধু একবার করতে হবে। Signing key **নিজের ফোনে তৈরি করবেন**। Keystore file, password, Base64 text বা GitHub Secret কাউকে পাঠাবেন না—ChatGPT-তেও নয়।

## ১) Termux প্রস্তুত করুন

Termux খুলে চালান:

```bash
pkg update
pkg install openjdk-17 openssl coreutils
```

তারপর Java ও keytool পরীক্ষা করুন:

```bash
java -version
keytool -help
```

## ২) Release keystore তৈরি করুন

একটি ব্যক্তিগত নিরাপদ ফোল্ডার বানিয়ে সেখানে যান:

```bash
mkdir -p ~/blazing-way-signing
cd ~/blazing-way-signing
```

তারপর এই কমান্ডটি চালান:

```bash
keytool -genkeypair -v \
  -keystore blazing-way-customer-release.p12 \
  -storetype PKCS12 \
  -alias blazingwaycustomer \
  -keyalg RSA -keysize 3072 -validity 10000
```

- Keytool যে password চাইবে, শক্তিশালী password দিন এবং নিরাপদ offline জায়গায় লিখে রাখুন।
- Name/Organization/City/Country-এর প্রশ্নে নিজের সঠিক তথ্য দিন।
- Alias ঠিক এই রাখুন: `blazingwaycustomer`
- Keystore password ও key password আলাদা হলে দুটিই সংরক্ষণ করুন। একই password ব্যবহার করলেও দুইটি Secret আলাদাভাবে সেট করবেন।

Keystore যাচাই করুন:

```bash
keytool -list -v \
  -keystore blazing-way-customer-release.p12 \
  -storetype PKCS12 \
  -alias blazingwaycustomer
```

## ৩) Base64 Secret তৈরি করুন

```bash
base64 -i blazing-way-customer-release.p12 | tr -d '\n' > keystore.base64.txt
```

`keystore.base64.txt`-এর সম্পূর্ণ লেখা কপি করুন। এটি গোপন signing material—কোনো chat, email, issue, commit বা repository file-এ দেবেন না।

## ৪) GitHub-এ চারটি Repository Secret যোগ করুন

এই পেজ খুলুন:

https://github.com/lazimhosen718-commits/blazing-way-admin/settings/secrets/actions

**New repository secret** দিয়ে একে একে নিচের Secret যোগ করুন:

| Secret Name | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `keystore.base64.txt`-এর সম্পূর্ণ Base64 লেখা |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | `blazingwaycustomer` |
| `ANDROID_KEY_PASSWORD` | Key password |

Secret-এর নাম হুবহু লিখবেন। কোনো Secret value আমাকে পাঠাবেন না।

## ৫) Build চালানো

চারটি Secret সংরক্ষণের পর এই workflow খুলুন:

https://github.com/lazimhosen718-commits/blazing-way-admin/actions/workflows/build-customer-apk.yml

- **Run workflow** চাপুন।
- Branch হিসেবে `customer-app-v2.0` নির্বাচন করুন।
- Workflow শেষ হওয়া পর্যন্ত অপেক্ষা করুন।
- Validate ধাপে debug APK build হয়; Release ধাপে signing key যাচাই করে signed release APK তৈরি ও publish করে।
- Release সফল না হলে APK-কে Final/Production APK বলা যাবে না।

## ৬) Key নিরাপদে সংরক্ষণ ও পরিষ্কার

- `blazing-way-customer-release.p12`-এর অন্তত দুইটি নিরাপদ offline backup রাখুন। Password আলাদা নিরাপদ স্থানে রাখুন।
- Keystore হারালে একই package name-এর app update করা কঠিন/অসম্ভব হতে পারে; তাই backup খুব গুরুত্বপূর্ণ।
- GitHub Secret সফলভাবে সংরক্ষণের পর অস্থায়ী Base64 text file মুছে দিন:

```bash
rm -f keystore.base64.txt
```

- Keystore file মুছবেন না; এটিই ভবিষ্যৎ APK update-এর signing identity।
- Keystore বা password কখনো GitHub repository-তে commit করবেন না।

## নিরাপত্তা যাচাই

বর্তমান workflow চারটি Secret আছে কি না পরীক্ষা করে, PKCS12 keystore decode ও OpenSSL দিয়ে validate করে, Release APK signature যাচাই করে। কোনো Secret না থাকলে signed release publish করে না। Debug APK unsigned/production signing identity ছাড়া তৈরি হয় এবং Final release হিসেবে ব্যবহার করা যাবে না।
