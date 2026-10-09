// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Lexikon",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "Lexikon", targets: ["Lexikon"]),
    ],
    targets: [
        .target(name: "LexikonCore"),
        .executableTarget(name: "Lexikon", dependencies: ["LexikonCore"]),
        .testTarget(name: "LexikonCoreTests", dependencies: ["LexikonCore"]),
    ]
)
