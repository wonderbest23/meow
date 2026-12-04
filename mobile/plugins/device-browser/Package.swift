// swift-tools-version: 5.9

import PackageDescription

// 오늘창업 앱 부품 — 기기 안 브라우저(lib/agent/device). 앱(CapApp-SPM)이 cap sync 로 이 꾸러미를 붙인다
let package = Package(
    name: "OneulstartDeviceBrowser",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "OneulstartDeviceBrowser",
            targets: ["DeviceBrowserPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        .target(
            name: "DeviceBrowserPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/DeviceBrowserPlugin",
            resources: [.copy("page-agent.js")])
    ]
)
