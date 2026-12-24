// SPDX-License-Identifier: Apache-2.0
#pragma once
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <string>

/**
 * Where the time of the frames goes. A package for tests writes a line of it to the log of the system every two seconds:
 * the mean and the longest of each step in milliseconds, and how much the frames drew. One for release takes no times.
 */
template <class Clock = std::chrono::steady_clock>
class FrameTimes {
public:
    enum Step { Idle, Timers, Script, Pages, Draw, Swap, Steps };
    /** The time from here to the end of its scope is that of `step`, and none of the step around it. */
    class Span {
    public:
        Span(FrameTimes& times, Step step) : times_(times), around_(times.Enter(step)) {}
        ~Span() { times_.Enter(around_); }
        Span(const Span&) = delete;
        Span& operator=(const Span&) = delete;
    private:
        FrameTimes& times_;
        const Step around_;
    };

    /** What the frame that is drawn now holds. */
    void Holds(uint32_t draws) { draws_ = draws; }
    /** The time of the frame ends here. Gives the line when it is due, and otherwise nothing. */
    std::string Shown(uint32_t context) {
        Enter(step_);
        for (int step = 0; step < Steps; ++step) {
            sum_[step] += frame_[step];
            if (frame_[step] > most_[step]) most_[step] = frame_[step];
            frame_[step] = 0;
        }
        if (!frames_ || draws_ < fewest_) fewest_ = draws_;
        if (!draws_) ++empty_;
        all_ += draws_;
        draws_ = 0;
        ++frames_;
        const double passed = std::chrono::duration<double, std::milli>(mark_ - since_).count();
        if (passed < 2000) return {};
        char line[400];
        const auto mean = [this](Step step) { return sum_[step] / frames_; };
        std::snprintf(line, sizeof line, "%.1f frames a second | ms, mean and longest: timers %.1f %.1f, script %.1f %.1f, "
            "pictures %.1f %.1f, drawing %.1f %.1f, showing %.1f %.1f, rest %.1f %.1f | 2D draws: mean %.0f, fewest %u, none in %u of %u frames | context %u",
            1000 * frames_ / passed, mean(Timers), most_[Timers], mean(Script), most_[Script], mean(Pages), most_[Pages],
            mean(Draw), most_[Draw], mean(Swap), most_[Swap], mean(Idle), most_[Idle], double(all_) / frames_, fewest_, empty_, frames_, context);
        for (int step = 0; step < Steps; ++step) sum_[step] = most_[step] = 0;
        frames_ = empty_ = 0;
        all_ = 0;
        since_ = mark_;
        return line;
    }
private:
    typename Clock::time_point mark_ = Clock::now(), since_ = mark_;
    Step step_ = Idle;
    double frame_[Steps]{}, sum_[Steps]{}, most_[Steps]{};
    uint32_t frames_ = 0, empty_ = 0, draws_ = 0, fewest_ = 0;
    uint64_t all_ = 0;
    Step Enter(Step step) {
        const auto now = Clock::now();
        frame_[step_] += std::chrono::duration<double, std::milli>(now - mark_).count();
        mark_ = now;
        const Step around = step_;
        step_ = step;
        return around;
    }
};
