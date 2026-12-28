module Main exposing (main)

import Maze exposing (..)


main : Solution ()
main =
    program solution


steps : Int -> Int
steps count =
    if count > 1 then
        count

    else
        1


solution : Action ()
solution =
    canMove
        |> andThen
            (\free ->
                let
                    total = steps 2
                in
                if free then
                    move |> andThen (\_ -> turnLeft)

                else
                    turnRight
            )
