// SPDX-License-Identifier: Apache-2.0
#import <Foundation/Foundation.h>

// Row-major, top-down 8-bit coverage followed by one advance per Unicode scalar.
// Layout uses at most 32 columns; zero or invalid requests return nil.
FOUNDATION_EXPORT NSData *EgretGlyphAtlas(NSString *characters, NSInteger cell, NSInteger fontSize);
