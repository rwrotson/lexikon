// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Lexikon",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "Lexikon", targets: ["Lexikon"]),
    ],
    dependencies: [
        .package(url: "https://github.com/sparkle-project/Sparkle", from: "2.6.0"),
    ],
    targets: [
        .target(name: "LexikonCore"),
        .executableTarget(
            name: "Lexikon",
            dependencies: ["LexikonCore", .product(name: "Sparkle", package: "Sparkle")],
            // Sparkle.framework is copied to Contents/Frameworks by `make bundle`.
            linkerSettings: [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])]
        ),
        .testTarget(name: "LexikonCoreTests", dependencies: ["LexikonCore"]),
    ]
)
